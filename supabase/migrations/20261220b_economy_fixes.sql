-- Поправки к 20261220_accounts.sql: без бонуса за проигрыш, стартовые 300 монет, раскраски по именам спрайтов.
-- Нужен, только если первый скрипт уже был запущен до этих поправок. Повторный запуск безопасен.

alter table public.progress alter column coins set default 300;

delete from public.items where id in ('checker', 'lightning', 'shark');
insert into public.items (id, kind, price) values ('check', 'paint', 200), ('bolt', 'paint', 300) on conflict (id) do nothing;

-- Награда за матч. Правила те же, что у гостя в игре (src/game/account.ts, matchReward):
-- против бота: раунд +10, победа в матче +50, за проигранный матч бонуса нет; Лёгкий ×0,5, Средний ×1, Сложный ×1,5;
-- первый матч дня с наградой ×2 (матч без монет бонус не тратит). Вдвоём на одном экране: +30 за матч, без множителей.
-- Матч чаще раза в 20 секунд не награждается (защита от накрутки).
create or replace function public.record_match(p_mode text, p_level text, p_arena text, p_my int, p_their int)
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

-- Перенос гостевого прогресса сразу после регистрации, один раз на аккаунт.
-- Монеты гостя заменяют стартовую сумму аккаунта (в них она уже есть), не больше 20 000, покупки — только существующие вещи, матчи идут в историю без награды.
create or replace function public.claim_guest(p_coins int, p_owned text[], p_car text, p_color text, p_paint text, p_matches jsonb)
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
