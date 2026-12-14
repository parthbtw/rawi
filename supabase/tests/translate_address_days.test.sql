-- Checks of supabase/migrations/20261214220000_translate_address_days.sql
-- with pgTAP. Run against a database that has every migration applied, for
-- example with `supabase test db`, or with psql as shown in
-- apps/web/lib/voicecard/README.md. Everything runs in one transaction
-- that is rolled back, so today's real counts are left as they were.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(31);

select has_table('public', 'translate_address_days', 'the translate_address_days table exists');
select is(
  (select relrowsecurity from pg_class where oid = 'public.translate_address_days'::regclass),
  true,
  'row level security is on'
);
select is(
  (select count(*)::int from pg_policies where tablename = 'translate_address_days'),
  0,
  'the table has no policies'
);
select ok(
  not has_table_privilege('anon', 'public.translate_address_days', 'select')
    and not has_table_privilege('anon', 'public.translate_address_days', 'insert')
    and not has_table_privilege('anon', 'public.translate_address_days', 'update')
    and not has_table_privilege('authenticated', 'public.translate_address_days', 'select')
    and not has_table_privilege('authenticated', 'public.translate_address_days', 'update'),
  'the public roles have no grants on the table'
);
select ok(
  has_table_privilege('service_role', 'public.translate_address_days', 'select')
    and has_table_privilege('service_role', 'public.translate_address_days', 'update')
    and has_table_privilege('service_role', 'public.translate_address_days', 'delete'),
  'the server role can read and write the table'
);
select ok(
  not has_function_privilege('anon', 'public.translate_reserve_share(text, bigint, bigint, bigint)', 'execute')
    and not has_function_privilege('authenticated', 'public.translate_reserve_share(text, bigint, bigint, bigint)', 'execute')
    and not has_function_privilege('anon', 'public.translate_settle_share(date, text, bigint, bigint)', 'execute')
    and not has_function_privilege('authenticated', 'public.translate_settle_share(date, text, bigint, bigint)', 'execute'),
  'the public roles cannot call the functions'
);
select ok(
  has_function_privilege('service_role', 'public.translate_reserve_share(text, bigint, bigint, bigint)', 'execute')
    and has_function_privilege('service_role', 'public.translate_settle_share(date, text, bigint, bigint)', 'execute'),
  'the server role can call the functions'
);
select ok(
  has_function_privilege('service_role', 'public.translate_reserve(bigint, bigint)', 'execute')
    and has_function_privilege('service_role', 'public.translate_settle(date, bigint, bigint)', 'execute'),
  'the older functions stay for the server version before this one'
);

-- Start today from nothing; the rollback at the end brings it back.
delete from public.translate_days
where day = (now() at time zone 'Asia/Dubai')::date;
delete from public.translate_address_days
where day >= (now() at time zone 'Asia/Dubai')::date - 1;

create temp table today on commit drop as
  select (now() at time zone 'Asia/Dubai')::date as day;

-- A day's cap of 1,000 for everyone, 400 for one address.
select is(
  public.translate_reserve_share('a', 300, 1000, 400),
  jsonb_build_object('ok', true, 'day', (select day from today)),
  'a call within both caps is reserved, on today''s date in the UAE'
);
select results_eq(
  $$ select spent_micro_usd, calls from public.translate_address_days
     where day = (now() at time zone 'Asia/Dubai')::date and address = 'a' $$,
  $$ values (300::bigint, 1) $$,
  'the address''s reservation is counted'
);
select is(
  (select spent_micro_usd from public.translate_days where day = (select day from today)),
  300::bigint,
  'and so is the day''s'
);
select is(
  public.translate_reserve_share('a', 100, 1000, 400) -> 'ok',
  'true'::jsonb,
  'a call that reaches the address''s share exactly is reserved'
);

create temp table by_address on commit drop as
  select public.translate_reserve_share('a', 1, 1000, 400) as answer;

select is((select answer -> 'ok' from by_address), 'false'::jsonb, 'a call past the address''s share is refused');
select is((select answer ->> 'reason' from by_address), 'address', 'it says the address''s share refused it');
select ok(
  (select abs(
     (answer ->> 'retry_after_s')::int
     - extract(epoch from ((((select day from today) + 1)::timestamp at time zone 'Asia/Dubai') - now()))
   ) <= 2 from by_address),
  'the wait ends at midnight in the UAE'
);
select results_eq(
  $$ select spent_micro_usd, calls, refused from public.translate_address_days
     where day = (now() at time zone 'Asia/Dubai')::date and address = 'a' $$,
  $$ values (400::bigint, 2, 1) $$,
  'a refused call reserves nothing and is counted as refused'
);
select is(
  (select spent_micro_usd from public.translate_days where day = (select day from today)),
  400::bigint,
  'nor does it reserve anything of the day'
);

select is(
  public.translate_reserve_share('b', 400, 1000, 400) -> 'ok',
  'true'::jsonb,
  'another address has its own share'
);

create temp table by_day on commit drop as
  select public.translate_reserve_share('c', 300, 1000, 400) as answer;

select is((select answer ->> 'reason' from by_day), 'day', 'a call past the day''s cap is refused for the day');
select results_eq(
  $$ select spent_micro_usd, calls, refused from public.translate_days
     where day = (now() at time zone 'Asia/Dubai')::date $$,
  $$ values (800::bigint, 3, 1) $$,
  'the day counts its calls and its own refusals'
);
select is(
  (select spent_micro_usd from public.translate_address_days
   where day = (select day from today) and address = 'c'),
  0::bigint,
  'the address refused for the day has nothing reserved'
);

select is(
  public.translate_settle_share((select day from today), 'a', 300, 50),
  '{"ok": true}'::jsonb,
  'a call that cost less than its reservation is settled'
);
select results_eq(
  $$ select (select spent_micro_usd from public.translate_address_days
             where day = (now() at time zone 'Asia/Dubai')::date and address = 'a'),
            (select spent_micro_usd from public.translate_days
             where day = (now() at time zone 'Asia/Dubai')::date) $$,
  $$ values (150::bigint, 550::bigint) $$,
  'settling gives back to the address and to the day what the call did not cost'
);
select is(
  public.translate_reserve_share('a', 250, 1000, 400) -> 'ok',
  'true'::jsonb,
  'what was given back can be reserved again'
);
select lives_ok(
  $$ select public.translate_settle_share((now() at time zone 'Asia/Dubai')::date, 'b', 1000000, 0) $$,
  'settling more than was spent is allowed'
);
select is(
  (select spent_micro_usd from public.translate_address_days
   where day = (select day from today) and address = 'b'),
  0::bigint,
  'the address''s count never goes below nothing'
);

-- The first call of a day deletes the addresses of days before yesterday.
delete from public.translate_days where day = (select day from today);
insert into public.translate_address_days (day, address, spent_micro_usd) values
  ((select day from today) - 2, 'old', 5),
  ((select day from today) - 1, 'yesterday', 5);
select is(
  public.translate_reserve_share('d', 1, 1000, 400) -> 'ok',
  'true'::jsonb,
  'the first call of a day is reserved'
);
select results_eq(
  $$ select address from public.translate_address_days
     where address in ('old', 'yesterday') order by address $$,
  $$ values ('yesterday'::text) $$,
  'it deletes days before yesterday and keeps yesterday for late settles'
);

select is(
  public.translate_reserve_share('', 1, 1000, 400),
  '{"error": "invalid_amount"}'::jsonb,
  'an empty address is refused'
);
select is(
  public.translate_reserve_share(repeat('x', 65), 1, 1000, 400),
  '{"error": "invalid_amount"}'::jsonb,
  'an address longer than a hash is refused'
);
select is(
  public.translate_reserve_share('a', 1, 1000, -1),
  '{"error": "invalid_amount"}'::jsonb,
  'a negative share is refused'
);

select * from finish();
rollback;
