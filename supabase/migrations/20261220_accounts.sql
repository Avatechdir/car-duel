-- Аккаунты Car Duel: профиль, кошелёк с покупками, история матчей.
-- Применяется один раз: вставить целиком в SQL Editor на supabase.com и нажать Run.
--
-- Защита: в каждой таблице включён RLS, игрок видит только свои строки.
-- Монеты и покупки клиент напрямую не меняет: только через функции ниже,
-- которые сами считают награду и проверяют цену. Цены живут в таблице items.

-- Каталог: машинки, цвета кузова, раскраски. Читать могут все, менять никто из клиентов.
create table public.items (
  id    text primary key,
  kind  text not null check (kind in ('car', 'color', 'paint')),
  price integer not null check (price >= 0)
);
alter table public.items enable row level security;
create policy "items: читают все" on public.items for select to anon, authenticated using (true);

insert into public.items (id, kind, price) values
  ('zhuk', 'car', 0), ('utyug', 'car', 300), ('blokha', 'car', 300), ('taksa', 'car', 500), ('bizon', 'car', 800),
  ('green', 'color', 100), ('yellow', 'color', 100), ('orange', 'color', 100), ('purple', 'color', 100),
  ('pink', 'color', 100), ('teal', 'color', 100), ('black', 'color', 100), ('white', 'color', 100),
  ('stripes', 'paint', 150), ('checker', 'paint', 200), ('lightning', 'paint', 300), ('shark', 'paint', 350), ('fire', 'paint', 400);

-- Профиль: имя игрока. Имя уникально без учёта регистра.
create table public.profiles (
  id         uuid primary key references auth.users on delete cascade,
  username   text not null check (char_length(username) between 3 and 16),
  created_at timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (lower(username));
alter table public.profiles enable row level security;
create policy "profiles: свой" on public.profiles for select to authenticated using (id = (select auth.uid()));

-- Кошелёк и покупки. car/color/paint — что сейчас выбрано (null = цвет команды / без раскраски).
create table public.progress (
  user_id         uuid primary key references auth.users on delete cascade,
  coins           integer not null default 300 check (coins >= 0), -- стартовая сумма, у гостя START_COINS в src/game/account.ts
  owned           text[]  not null default '{zhuk}',
  car             text    not null default 'zhuk',
  color           text,
  paint           text,
  last_bonus_day  date,                            -- день последнего «первого матча дня ×2»
  guest_claimed   boolean not null default false,  -- гостевой прогресс уже перенесён
  updated_at      timestamptz not null default now()
);
alter table public.progress enable row level security;
create policy "progress: свой" on public.progress for select to authenticated using (user_id = (select auth.uid()));

-- История матчей. won = null для игры вдвоём на одном экране (непонятно, кто из двоих владелец).
create table public.matches (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users on delete cascade,
  mode        text not null check (mode in ('bot', 'pvp')),
  bot_level   text check (bot_level in ('easy', 'medium', 'hard')),
  arena       text,
  my_score    smallint not null check (my_score between 0 and 5),
  their_score smallint not null check (their_score between 0 and 5),
  won         boolean,
  coins       integer not null default 0,
  played_at   timestamptz not null default now()
);
create index matches_user_time on public.matches (user_id, played_at desc);
alter table public.matches enable row level security;
create policy "matches: свои" on public.matches for select to authenticated using (user_id = (select auth.uid()));

-- Новый пользователь: профиль с именем из регистрации и пустой кошелёк.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username) values (new.id, coalesce(new.raw_user_meta_data ->> 'username', 'player'));
  insert into public.progress (user_id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Награда за матч. Правила те же, что у гостя в игре (src/game/account.ts, matchReward):
-- против бота: раунд +10, победа в матче +50, за проигранный матч бонуса нет; Лёгкий ×0,5, Средний ×1, Сложный ×1,5;
-- первый матч дня с наградой ×2 (матч без монет бонус не тратит). Вдвоём на одном экране: +30 за матч, без множителей.
-- Матч чаще раза в 20 секунд не награждается (защита от накрутки).
create function public.record_match(p_mode text, p_level text, p_arena text, p_my int, p_their int)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pr public.progress;
  won boolean;
  reward numeric := 0;
  bonus boolean := false;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_mode not in ('bot', 'pvp') or p_my not between 0 and 5 or p_their not between 0 and 5 then
    raise exception 'bad match';
  end if;
  select * into pr from public.progress where user_id = uid for update;
  if p_mode = 'bot' then
    won := p_my > p_their;
    reward := p_my * 10 + case when won then 50 else 0 end;
    reward := reward * case p_level when 'easy' then 0.5 when 'hard' then 1.5 else 1 end;
    if reward > 0 and pr.last_bonus_day is distinct from current_date then
      reward := reward * 2;
      bonus := true;
    end if;
  else
    reward := 30;
  end if;
  if exists (select 1 from public.matches where user_id = uid and played_at > now() - interval '20 seconds') then
    reward := 0;
    bonus := false;
  end if;
  insert into public.matches (user_id, mode, bot_level, arena, my_score, their_score, won, coins)
    values (uid, p_mode, case when p_mode = 'bot' then p_level end, p_arena, p_my, p_their, won, round(reward));
  update public.progress set coins = coins + round(reward)::int,
    last_bonus_day = case when bonus then current_date else last_bonus_day end, updated_at = now()
    where user_id = uid;
  return round(reward)::int;
end $$;

-- Покупка: хватает монет и вещь ещё не куплена.
create function public.buy_item(p_item text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cost integer;
begin
  if uid is null then raise exception 'not signed in'; end if;
  select price into cost from public.items where id = p_item;
  if cost is null then raise exception 'no such item'; end if;
  update public.progress set coins = coins - cost, owned = array_append(owned, p_item), updated_at = now()
    where user_id = uid and coins >= cost and not (p_item = any(owned));
  if not found then raise exception 'not enough coins or already owned'; end if;
end $$;

-- Выбор машинки, цвета и раскраски: только из купленного (null = цвет команды / без раскраски).
create function public.equip(p_car text, p_color text, p_paint text) returns void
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

-- Перенос гостевого прогресса сразу после регистрации, один раз на аккаунт.
-- Монеты гостя заменяют стартовую сумму аккаунта (в них она уже есть), не больше 20 000, покупки — только существующие вещи, матчи идут в историю без награды.
create function public.claim_guest(p_coins int, p_owned text[], p_car text, p_color text, p_paint text, p_matches jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  m jsonb;
begin
  if uid is null then raise exception 'not signed in'; end if;
  update public.progress set
      coins = least(greatest(coalesce(p_coins, 0), 0), 20000),
      owned = array(select distinct unnest(owned || coalesce(p_owned, '{}')) intersect select id from public.items),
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
      insert into public.matches (user_id, mode, bot_level, arena, my_score, their_score, won, coins, played_at)
      values (uid, m ->> 'mode', m ->> 'level', m ->> 'arena', (m ->> 'my')::smallint, (m ->> 'their')::smallint,
        (m ->> 'won')::boolean, 0, coalesce((m ->> 'at')::timestamptz, now()));
    exception when others then null; -- испорченную запись гостя пропускаем
    end;
  end loop;
end $$;

-- Чтение таблиц через API (строки всё равно ограничены политиками выше).
grant select on public.items to anon, authenticated;
grant select on public.profiles, public.progress, public.matches to authenticated;

-- Функции доступны только вошедшим игрокам.
revoke execute on function public.record_match, public.buy_item, public.equip, public.claim_guest from public, anon;
grant execute on function public.record_match, public.buy_item, public.equip, public.claim_guest to authenticated;
revoke execute on function public.handle_new_user from public, anon, authenticated;
