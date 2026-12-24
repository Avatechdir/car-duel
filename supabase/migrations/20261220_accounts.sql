-- Аккаунты Car Duel: профиль, кошелёк с покупками, лестница гонщиков, серия «всё или ничего», история матчей.
-- Применяется вставкой целиком в SQL Editor на supabase.com и кнопкой Run.
-- Скрипт можно запускать повторно: он доводит базу до текущей версии, ничего не теряя.
--
-- Защита: в каждой таблице включён RLS, игрок видит только свои строки.
-- Монеты и покупки клиент напрямую не меняет: только через функции ниже,
-- которые сами считают награду и проверяют цену. Цены живут в таблице items.

-- ——— Каталог: машинки, цвета кузова, раскраски, цвета-трофеи лестницы (не продаются) ———
create table if not exists public.items (
  id    text primary key,
  kind  text not null,
  price integer not null check (price >= 0)
);
alter table public.items drop constraint if exists items_kind_check;
alter table public.items add constraint items_kind_check check (kind in ('car', 'color', 'paint', 'trophy'));
alter table public.items enable row level security;
drop policy if exists "items: читают все" on public.items;
create policy "items: читают все" on public.items for select to anon, authenticated using (true);

delete from public.items where id in ('checker', 'lightning', 'shark'); -- имена из первой версии
insert into public.items (id, kind, price) values
  ('zhuk', 'car', 0), ('utyug', 'car', 300), ('blokha', 'car', 300), ('taksa', 'car', 500), ('bizon', 'car', 800),
  ('green', 'color', 100), ('yellow', 'color', 100), ('orange', 'color', 100), ('purple', 'color', 100),
  ('pink', 'color', 100), ('teal', 'color', 100), ('black', 'color', 100), ('white', 'color', 100),
  ('stripes', 'paint', 150), ('check', 'paint', 200), ('bolt', 'paint', 300), ('fire', 'paint', 400),
  ('retro', 'paint', 500), ('hex', 'paint', 600), ('splash', 'paint', 700), ('shards', 'paint', 900), ('champion', 'paint', 1200),
  ('t-mint', 'trophy', 0), ('t-caramel', 'trophy', 0), ('t-lavender', 'trophy', 0), ('t-bordeaux', 'trophy', 0),
  ('t-copper', 'trophy', 0), ('t-lime', 'trophy', 0), ('t-granite', 'trophy', 0), ('t-gold', 'trophy', 0),
  ('t-raspberry', 'trophy', 0), ('t-chrome', 'trophy', 0)
on conflict (id) do update set kind = excluded.kind, price = excluded.price;

-- Карьера: 10 этапов (src/sim/racers.ts). Приз за первую победу, цвет-трофей и машинка этапа; уровень — для множителя награды.
-- Машинки не продаются: Блоха после этапа 2, Утюг после 4, Такса после 6, Бизон после 8 (unlockStage в src/sim/career.ts).
-- Те же числа у гостя: ladderPrize, TROPHY_IDS и settleGuest в src/game/account.ts.
drop function if exists public.ladder_racer(int);
create or replace function public.ladder_racer(i int, out level text, out prize int, out trophy text, out car text)
language sql immutable set search_path = '' as $$
  select case when i < 3 then 'easy' when i < 6 then 'medium' else 'hard' end,
         100 + 50 * i,
         (array['t-mint', 't-caramel', 't-lavender', 't-bordeaux', 't-copper', 't-lime', 't-granite', 't-gold', 't-raspberry', 't-chrome'])[i + 1],
         (array[null, 'blokha', null, 'utyug', null, 'taksa', null, 'bizon', null, null])[i + 1]
$$;

-- Машинки, положенные тому, кто прошёл p_ladder этапов.
create or replace function public.career_cars(p_ladder int) returns text[]
language sql immutable set search_path = '' as $$
  select array(select c from unnest(array['blokha', 'utyug', 'taksa', 'bizon']) with ordinality as t(c, n) where p_ladder >= 2 * n)
$$;

-- ——— Профиль: имя игрока, уникально без учёта регистра ———
create table if not exists public.profiles (
  id         uuid primary key references auth.users on delete cascade,
  username   text not null check (char_length(username) between 3 and 16),
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_username_key on public.profiles (lower(username));
alter table public.profiles enable row level security;
drop policy if exists "profiles: свой" on public.profiles;
create policy "profiles: свой" on public.profiles for select to authenticated using (id = (select auth.uid()));

-- ——— Кошелёк, покупки, лестница, серия ———
-- car/color/paint — что сейчас надето (null = цвет команды / родная раскраска).
-- Серия: streak_wins побед подряд, streak_sum — их награды; банк = streak_sum × 2^(streak_wins − 1).
-- streak_open = игрок выбрал «рискнуть» и банк ждёт следующего матча с ботом или гонщиком.
create table if not exists public.progress (
  user_id         uuid primary key references auth.users on delete cascade,
  coins           integer not null default 300 check (coins >= 0),
  owned           text[]  not null default '{zhuk}',
  car             text    not null default 'zhuk',
  color           text,
  paint           text,
  last_bonus_day  date,
  guest_claimed   boolean not null default false,
  updated_at      timestamptz not null default now()
);
-- Стартовая сумма нового игрока; у гостя — START_COINS в src/game/account.ts.
alter table public.progress alter column coins set default 300;
alter table public.progress add column if not exists ladder integer not null default 0; -- сколько гонщиков побеждено
alter table public.progress add column if not exists streak_wins integer not null default 0;
alter table public.progress add column if not exists streak_sum integer not null default 0;
alter table public.progress add column if not exists streak_open boolean not null default false;
-- Карьера: прошедшие этапы до обновления один раз получают машинки за них (купленная раньше — возвращается её ценой).
alter table public.progress add column if not exists career_migrated boolean not null default false;
alter table public.progress enable row level security;
drop policy if exists "progress: свой" on public.progress;
create policy "progress: свой" on public.progress for select to authenticated using (user_id = (select auth.uid()));

update public.progress p set
    coins = coins + (select coalesce(sum(i.price), 0) from public.items i where i.id = any(public.career_cars(p.ladder)) and i.id = any(p.owned)),
    owned = p.owned || array(select c from unnest(public.career_cars(p.ladder)) c where not (c = any(p.owned))), -- порядок прежних вещей сохраняется
    career_migrated = true
  where not career_migrated;

-- ——— История матчей. won = null для игры вдвоём на одном экране ———
create table if not exists public.matches (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users on delete cascade,
  mode        text not null,
  bot_level   text check (bot_level in ('easy', 'medium', 'hard')),
  arena       text,
  my_score    smallint not null check (my_score between 0 and 5),
  their_score smallint not null check (their_score between 0 and 5),
  won         boolean,
  coins       integer not null default 0,
  played_at   timestamptz not null default now()
);
alter table public.matches add column if not exists racer integer;
alter table public.matches drop constraint if exists matches_mode_check;
alter table public.matches add constraint matches_mode_check check (mode in ('bot', 'pvp', 'ladder'));
create index if not exists matches_user_time on public.matches (user_id, played_at desc);
alter table public.matches enable row level security;
drop policy if exists "matches: свои" on public.matches;
create policy "matches: свои" on public.matches for select to authenticated using (user_id = (select auth.uid()));

-- Чтение таблиц через API (строки всё равно ограничены политиками выше).
grant select on public.items to anon, authenticated;
grant select on public.profiles, public.progress, public.matches to authenticated;

-- ——— Новый пользователь: профиль с именем из регистрации и кошелёк со стартовой суммой ———
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username) values (new.id, coalesce(new.raw_user_meta_data ->> 'username', 'player'));
  insert into public.progress (user_id) values (new.id);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
-- Игроки, зарегистрированные до этого скрипта, получают профиль и кошелёк сейчас.
insert into public.profiles (id, username)
  select id, coalesce(raw_user_meta_data ->> 'username', 'player-' || left(id::text, 6)) from auth.users on conflict do nothing;
insert into public.progress (user_id) select id from auth.users on conflict do nothing;

-- ——— Серия «всё или ничего» ———
-- Забрать банк в кошелёк. Возвращает, сколько зачислено.
create or replace function public.streak_take() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  bank integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select streak_sum * (1 << greatest(streak_wins - 1, 0)) into bank from public.progress where user_id = uid and streak_wins > 0 for update;
  if bank is null then return 0; end if;
  update public.progress set coins = coins + bank, streak_wins = 0, streak_sum = 0, streak_open = false, updated_at = now()
    where user_id = uid;
  return bank;
end $$;

-- Рискнуть: банк ждёт следующего матча с ботом. Можно после 1–3 побед подряд (после 4-й банк ×8 зачисляется сам).
create or replace function public.streak_risk() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  update public.progress set streak_open = true, updated_at = now()
    where user_id = auth.uid() and streak_wins between 1 and 3 and not streak_open;
end $$;

-- ——— Итог матча ———
-- Награда (те же правила, что у гостя в src/game/account.ts):
--   с ботом и на лестнице: раунд +10, победа в матче +50, за проигранный матч бонуса нет;
--   Лёгкий ×0,5, Средний ×1, Сложный ×1,5; первый матч дня с наградой ×2;
--   вдвоём на одном экране: +30 за матч. Матч чаще раза в 20 секунд не награждается.
-- С ботом и на лестнице победа кладёт награду за матч в банк серии (приз лестницы идёт сразу в кошелёк), а не в кошелёк; проигрыш в открытой серии сжигает банк.
-- В карьере первая победа на очередном этапе даёт приз, цвет-трофей и машинку этапа (уже купленная — её ценой) и открывает следующий.
-- Нерешённый банк (победа без «забрать» и без «рискнуть») зачисляется перед следующим матчем.
-- Ответ: coins — зачислено сейчас, reward — награда за матч, bank и wins — банк серии,
-- burned — сгоревший банк, prize и trophy — приз лестницы.
drop function if exists public.record_match(text, text, text, int, int);
create or replace function public.record_match(p_mode text, p_level text, p_arena text, p_my int, p_their int, p_racer int default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pr public.progress;
  won boolean;
  lvl text := p_level;
  reward numeric := 0;
  bonus boolean := false;
  credited integer := 0;
  burned integer := 0;
  prize integer := 0;
  trophy text;
  car_won text;
  car_refund integer := 0;
  r record;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_mode not in ('bot', 'pvp', 'ladder') or p_my not between 0 and 5 or p_their not between 0 and 5 then
    raise exception 'bad match';
  end if;
  select * into pr from public.progress where user_id = uid for update;
  if p_mode = 'ladder' then
    if p_racer is null or p_racer not between 0 and 9 or p_racer > pr.ladder then raise exception 'racer locked'; end if;
    r := public.ladder_racer(p_racer);
    lvl := r.level;
  end if;

  -- Нерешённый банк прошлой серии — в кошелёк.
  if pr.streak_wins > 0 and not pr.streak_open then
    credited := pr.streak_sum * (1 << (pr.streak_wins - 1));
    pr.streak_wins := 0;
    pr.streak_sum := 0;
  end if;

  won := case when p_mode = 'pvp' then null else p_my > p_their end;
  if p_mode = 'pvp' then
    reward := 30;
  else
    reward := (p_my * 10 + case when won then 50 else 0 end) * case lvl when 'easy' then 0.5 when 'hard' then 1.5 else 1 end;
    if reward > 0 and pr.last_bonus_day is distinct from current_date then
      reward := reward * 2;
      bonus := true;
    end if;
  end if;
  if exists (select 1 from public.matches where user_id = uid and played_at > now() - interval '20 seconds') then
    reward := 0;
    bonus := false;
  end if;
  reward := round(reward);

  if p_mode in ('bot', 'ladder') and won then
    if not pr.streak_open then pr.streak_wins := 0; pr.streak_sum := 0; end if;
    pr.streak_wins := pr.streak_wins + 1;
    pr.streak_sum := pr.streak_sum + reward::int;
    pr.streak_open := false;
    if pr.streak_wins >= 4 then -- ×8 — потолок, банк зачисляется сам
      credited := credited + pr.streak_sum * 8;
      pr.streak_wins := 0;
      pr.streak_sum := 0;
    end if;
  elsif p_mode in ('bot', 'ladder') then
    if pr.streak_open then burned := pr.streak_sum * (1 << (pr.streak_wins - 1)); end if;
    pr.streak_wins := 0;
    pr.streak_sum := 0;
    pr.streak_open := false;
    credited := credited + reward::int;
  else
    credited := credited + reward::int;
  end if;

  if p_mode = 'ladder' and won and p_racer = pr.ladder then
    prize := r.prize;
    trophy := r.trophy;
    credited := credited + prize;
    pr.ladder := pr.ladder + 1;
    if not (trophy = any(pr.owned)) then pr.owned := array_append(pr.owned, trophy); end if;
    if r.car is not null then
      if r.car = any(pr.owned) then
        select price into car_refund from public.items where id = r.car;
        credited := credited + coalesce(car_refund, 0);
      else
        car_won := r.car;
        pr.owned := array_append(pr.owned, r.car);
      end if;
    end if;
  end if;

  insert into public.matches (user_id, mode, bot_level, arena, my_score, their_score, won, coins, racer)
    values (uid, p_mode, case when p_mode <> 'pvp' then lvl end, p_arena, p_my, p_their, won, reward::int, p_racer);
  update public.progress set coins = coins + credited, owned = pr.owned, ladder = pr.ladder,
      streak_wins = pr.streak_wins, streak_sum = pr.streak_sum, streak_open = pr.streak_open,
      last_bonus_day = case when bonus then current_date else last_bonus_day end, updated_at = now()
    where user_id = uid;
  return jsonb_build_object('coins', credited, 'reward', reward::int, 'bank', pr.streak_sum * (1 << greatest(pr.streak_wins - 1, 0)),
    'wins', pr.streak_wins, 'burned', burned, 'prize', prize, 'trophy', trophy, 'car', car_won, 'carRefund', coalesce(car_refund, 0));
end $$;

-- ——— Покупка: хватает монет, вещь продаётся и ещё не куплена. Машинки не продаются: их открывает карьера ———
create or replace function public.buy_item(p_item text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cost integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select price into cost from public.items where id = p_item and kind not in ('trophy', 'car');
  if cost is null then raise exception 'not for sale'; end if;
  update public.progress set coins = coins - cost, owned = array_append(owned, p_item), updated_at = now()
    where user_id = uid and coins >= cost and not (p_item = any(owned));
  if not found then raise exception 'not enough coins or already owned'; end if;
end $$;

-- ——— Выбор машинки, цвета и раскраски из своего (null = цвет команды / родная раскраска) ———
create or replace function public.equip(p_car text, p_color text, p_paint text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in'; end if;
  update public.progress set car = p_car, color = p_color, paint = p_paint, updated_at = now()
    where user_id = uid and p_car = any(owned)
      and (p_color is null or p_color = any(owned)) and (p_paint is null or p_paint = any(owned));
  if not found then raise exception 'not owned'; end if;
end $$;

-- ——— Перенос гостевого прогресса сразу после регистрации, один раз на аккаунт ———
-- Монеты гостя заменяют стартовую сумму аккаунта (в них она уже есть), не больше 20 000;
-- вещи — только существующие; лестница — не дальше 10; машинки за пройденные этапы добавляются по лестнице
-- (машинки из списка гостя остаются: гость мог купить их до карьеры); матчи идут в историю без награды.
drop function if exists public.claim_guest(int, text[], text, text, text, jsonb);
create or replace function public.claim_guest(p_coins int, p_owned text[], p_car text, p_color text, p_paint text, p_matches jsonb, p_ladder int default 0)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  m jsonb;
begin
  if uid is null then raise exception 'not signed in'; end if;
  update public.progress set
      coins = least(greatest(coalesce(p_coins, 0), 0), 20000),
      owned = array(select distinct unnest(owned || coalesce(p_owned, '{}') || public.career_cars(least(greatest(coalesce(p_ladder, 0), 0), 10)))
        intersect select id from public.items),
      career_migrated = true,
      ladder = least(greatest(coalesce(p_ladder, 0), 0), 10),
      guest_claimed = true, updated_at = now()
    where user_id = uid and not guest_claimed;
  if not found then return; end if;
  update public.progress set
      car = case when p_car = any(owned) then p_car else car end,
      color = case when p_color = any(owned) then p_color else null end,
      paint = case when p_paint = any(owned) then p_paint else null end
    where user_id = uid;
  for m in select * from jsonb_array_elements(coalesce(p_matches, '[]'::jsonb)) limit 500 loop
    begin
      insert into public.matches (user_id, mode, bot_level, arena, my_score, their_score, won, coins, racer, played_at)
      values (uid, m ->> 'mode', m ->> 'level', m ->> 'arena', (m ->> 'my')::smallint, (m ->> 'their')::smallint,
        (m ->> 'won')::boolean, 0, (m ->> 'racer')::int, coalesce((m ->> 'at')::timestamptz, now()));
    exception when others then null; -- испорченную запись гостя пропускаем
    end;
  end loop;
end $$;

-- Функции доступны только вошедшим игрокам.
revoke execute on function public.record_match, public.buy_item, public.equip, public.claim_guest, public.streak_take, public.streak_risk from public, anon;
grant execute on function public.record_match, public.buy_item, public.equip, public.claim_guest, public.streak_take, public.streak_risk to authenticated;
revoke execute on function public.handle_new_user from public, anon, authenticated;
