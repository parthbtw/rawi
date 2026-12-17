-- Each address's share of the translate route's daily spending cap
-- (apps/web/lib/translate). One address may spend at most a share of the
-- day's cap (ADDRESS_DAY_SHARE in lib/translate/limits.ts), so one script
-- cannot use up the day and stop English for everyone.
--
-- translate_reserve_share checks the day's cap for everyone (the table
-- translate_days of 20261214210000_translate_days.sql) and the address's
-- share in one step, and translate_settle_share settles both. The server
-- sends a keyed hash of the address, never the address itself, and rows of
-- days before yesterday are deleted by the first call of each UAE day.
--
-- translate_reserve and translate_settle stay, for the server version that
-- runs until the one using these functions is live.
--
-- Only the server's role may use the table and the functions (grants at
-- the end of this file).

create table public.translate_address_days (
  day date not null,
  address text not null check (char_length(address) between 1 and 64),
  spent_micro_usd bigint not null default 0 check (spent_micro_usd >= 0),
  calls integer not null default 0 check (calls >= 0),
  refused integer not null default 0 check (refused >= 0),
  primary key (day, address)
);

comment on table public.translate_address_days is
  'Spending of the translate route per UAE day and address (a keyed hash, not '
  'the address), in millionths of a US dollar, with the calls it allowed and '
  'refused because of the address''s share.';

alter table public.translate_address_days enable row level security;

-- Reserves p_amount (millionths of a US dollar) for one call of p_address,
-- against the day's cap for everyone p_day_cap and the address's share
-- p_address_cap. Answers {"ok": true, "day": ...}, or when the call would
-- pass either {"ok": false, "reason": "day" or "address", "day": ...,
-- "retry_after_s": seconds until the next UAE day}, and then reserves
-- nothing.
create function public.translate_reserve_share(
  p_address text,
  p_amount bigint,
  p_day_cap bigint,
  p_address_cap bigint
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Dubai';
  v_day date := v_now::date;
  v_retry integer;
  v_day_spent bigint;
  v_address_spent bigint;
begin
  if p_address is null or char_length(p_address) not between 1 and 64
     or p_amount is null or p_amount < 0 or p_amount > 1000000
     or p_day_cap is null or p_day_cap < 0 or p_day_cap > 100000000
     or p_address_cap is null or p_address_cap < 0 or p_address_cap > 100000000 then
    return jsonb_build_object('error', 'invalid_amount');
  end if;
  v_retry := greatest(1, ceil(extract(epoch from ((v_day + 1)::timestamp - v_now)))::integer);

  insert into public.translate_days (day) values (v_day) on conflict (day) do nothing;
  if found then
    -- The first call of a UAE day. A call settles on the day it reserved,
    -- so only today and yesterday are still needed.
    delete from public.translate_address_days where day < v_day - 1;
  end if;
  insert into public.translate_address_days (day, address)
  values (v_day, p_address)
  on conflict (day, address) do nothing;

  -- Always the day's row first and the address's row second, the same
  -- order as translate_settle_share, so two calls never wait on each
  -- other in a circle.
  select spent_micro_usd into v_day_spent
  from public.translate_days
  where day = v_day
  for update;
  select spent_micro_usd into v_address_spent
  from public.translate_address_days
  where day = v_day and address = p_address
  for update;

  if v_day_spent + p_amount > p_day_cap then
    update public.translate_days
    set refused = refused + 1
    where day = v_day;
    return jsonb_build_object(
      'ok', false, 'reason', 'day', 'day', v_day, 'retry_after_s', v_retry
    );
  end if;
  if v_address_spent + p_amount > p_address_cap then
    update public.translate_address_days
    set refused = refused + 1
    where day = v_day and address = p_address;
    return jsonb_build_object(
      'ok', false, 'reason', 'address', 'day', v_day, 'retry_after_s', v_retry
    );
  end if;

  update public.translate_days
  set spent_micro_usd = spent_micro_usd + p_amount,
      calls = calls + 1
  where day = v_day;
  update public.translate_address_days
  set spent_micro_usd = spent_micro_usd + p_amount,
      calls = calls + 1
  where day = v_day and address = p_address;
  return jsonb_build_object('ok', true, 'day', v_day);
end;
$$;

-- Replaces a reservation of p_address by what the call really cost, on the
-- day the reservation was made, for the day's total and the address's
-- share. Answers {"ok": true}.
create function public.translate_settle_share(
  p_day date,
  p_address text,
  p_reserved bigint,
  p_actual bigint
)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if p_day is null
     or p_address is null or char_length(p_address) not between 1 and 64
     or p_reserved is null or p_reserved < 0 or p_reserved > 1000000
     or p_actual is null or p_actual < 0 or p_actual > 1000000 then
    return jsonb_build_object('error', 'invalid_amount');
  end if;
  if p_actual <> p_reserved then
    update public.translate_days
    set spent_micro_usd = greatest(0, spent_micro_usd + p_actual - p_reserved)
    where day = p_day;
    update public.translate_address_days
    set spent_micro_usd = greatest(0, spent_micro_usd + p_actual - p_reserved)
    where day = p_day and address = p_address;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Supabase grants new tables and functions in public to anon and
-- authenticated by default, so the grants are taken back here.
revoke all on table public.translate_address_days from anon, authenticated, public;
grant select, insert, update, delete on table public.translate_address_days to service_role;

revoke all on function public.translate_reserve_share(text, bigint, bigint, bigint)
  from public, anon, authenticated;
revoke all on function public.translate_settle_share(date, text, bigint, bigint)
  from public, anon, authenticated;
grant execute on function public.translate_reserve_share(text, bigint, bigint, bigint)
  to service_role;
grant execute on function public.translate_settle_share(date, text, bigint, bigint)
  to service_role;
