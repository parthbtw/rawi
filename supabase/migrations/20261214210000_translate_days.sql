-- The daily spending cap of POST /api/translate (apps/web/lib/translate).
--
-- The route pays OpenAI for every English line it writes. Before each call
-- the server reserves the most the call can cost against the day's cap, and
-- afterwards it settles the reservation to what the call really cost. The
-- count is kept here, so the cap holds for all of the route's servers
-- together. A day is a calendar day in the UAE, so the cap starts again at
-- midnight there.
--
-- Only the server's role may use the table and the functions (grants at
-- the end of this file).

create table public.translate_days (
  day date primary key,
  spent_micro_usd bigint not null default 0 check (spent_micro_usd >= 0),
  calls integer not null default 0 check (calls >= 0),
  refused integer not null default 0 check (refused >= 0)
);

comment on table public.translate_days is
  'Spending of the translate route per UAE day, in millionths of a US dollar, '
  'with the calls it allowed and refused.';

alter table public.translate_days enable row level security;

-- Reserves p_amount (millionths of a US dollar) for one call against the
-- day's cap p_day_cap. Answers {"ok": true, "day": ...}, or when the call
-- would pass the cap {"ok": false, "day": ..., "retry_after_s": seconds
-- until the next UAE day}, and then reserves nothing.
create function public.translate_reserve(p_amount bigint, p_day_cap bigint)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Dubai';
  v_day date := v_now::date;
begin
  if p_amount is null or p_amount < 0 or p_amount > 1000000
     or p_day_cap is null or p_day_cap < 0 or p_day_cap > 100000000 then
    return jsonb_build_object('error', 'invalid_amount');
  end if;
  insert into public.translate_days (day) values (v_day) on conflict (day) do nothing;
  update public.translate_days
  set spent_micro_usd = spent_micro_usd + p_amount,
      calls = calls + 1
  where day = v_day
    and spent_micro_usd + p_amount <= p_day_cap;
  if found then
    return jsonb_build_object('ok', true, 'day', v_day);
  end if;
  update public.translate_days
  set refused = refused + 1
  where day = v_day;
  return jsonb_build_object(
    'ok', false,
    'day', v_day,
    'retry_after_s',
    greatest(1, ceil(extract(epoch from ((v_day + 1)::timestamp - v_now)))::integer)
  );
end;
$$;

-- Replaces a reservation by what the call really cost, on the day the
-- reservation was made. Answers {"ok": true}.
create function public.translate_settle(p_day date, p_reserved bigint, p_actual bigint)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if p_day is null
     or p_reserved is null or p_reserved < 0 or p_reserved > 1000000
     or p_actual is null or p_actual < 0 or p_actual > 1000000 then
    return jsonb_build_object('error', 'invalid_amount');
  end if;
  if p_actual <> p_reserved then
    update public.translate_days
    set spent_micro_usd = greatest(0, spent_micro_usd + p_actual - p_reserved)
    where day = p_day;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Supabase grants new tables and functions in public to anon and
-- authenticated by default, so the grants are taken back here.
revoke all on table public.translate_days from anon, authenticated, public;
grant select, insert, update, delete on table public.translate_days to service_role;

revoke all on function public.translate_reserve(bigint, bigint) from public, anon, authenticated;
revoke all on function public.translate_settle(date, bigint, bigint) from public, anon, authenticated;
grant execute on function public.translate_reserve(bigint, bigint) to service_role;
grant execute on function public.translate_settle(date, bigint, bigint) to service_role;
