-- Checks of supabase/migrations/20261214210000_translate_days.sql with
-- pgTAP. Run against a database that has every migration applied, for
-- example with `supabase test db`, or with psql as shown in
-- apps/web/lib/voicecard/README.md. Everything runs in one transaction
-- that is rolled back, so today's real count is left as it was.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(30);

select has_table('public', 'translate_days', 'the translate_days table exists');
select is(
  (select relrowsecurity from pg_class where oid = 'public.translate_days'::regclass),
  true,
  'row level security is on'
);
select is(
  (select count(*)::int from pg_policies where tablename = 'translate_days'),
  0,
  'the table has no policies'
);
select ok(
  not has_table_privilege('anon', 'public.translate_days', 'select')
    and not has_table_privilege('anon', 'public.translate_days', 'insert')
    and not has_table_privilege('anon', 'public.translate_days', 'update')
    and not has_table_privilege('authenticated', 'public.translate_days', 'select')
    and not has_table_privilege('authenticated', 'public.translate_days', 'update'),
  'the public roles have no grants on the table'
);
select ok(
  has_table_privilege('service_role', 'public.translate_days', 'select')
    and has_table_privilege('service_role', 'public.translate_days', 'update'),
  'the server role can read and write the table'
);
select ok(
  not has_function_privilege('anon', 'public.translate_reserve(bigint, bigint)', 'execute')
    and not has_function_privilege('authenticated', 'public.translate_reserve(bigint, bigint)', 'execute')
    and not has_function_privilege('anon', 'public.translate_settle(date, bigint, bigint)', 'execute')
    and not has_function_privilege('authenticated', 'public.translate_settle(date, bigint, bigint)', 'execute'),
  'the public roles cannot call the functions'
);
select ok(
  has_function_privilege('service_role', 'public.translate_reserve(bigint, bigint)', 'execute')
    and has_function_privilege('service_role', 'public.translate_settle(date, bigint, bigint)', 'execute'),
  'the server role can call the functions'
);

-- Start today from nothing; the rollback at the end brings it back.
delete from public.translate_days
where day = (now() at time zone 'Asia/Dubai')::date;

create temp table today on commit drop as
  select (now() at time zone 'Asia/Dubai')::date as day;

select is(
  public.translate_reserve(400, 1000),
  jsonb_build_object('ok', true, 'day', (select day from today)),
  'a call within the cap is reserved, on today''s date in the UAE'
);
select is(
  (select spent_micro_usd from public.translate_days where day = (select day from today)),
  400::bigint,
  'the reservation is counted'
);
select is(
  public.translate_reserve(600, 1000),
  jsonb_build_object('ok', true, 'day', (select day from today)),
  'a call that reaches the cap exactly is reserved'
);

create temp table refused on commit drop as
  select public.translate_reserve(1, 1000) as answer;

select is((select answer -> 'ok' from refused), 'false'::jsonb, 'a call past the cap is refused');
select ok(
  (select (answer ->> 'retry_after_s')::int between 1 and 86400 from refused),
  'a refusal says how long until the next day, at most a day'
);
select ok(
  (select abs(
     (answer ->> 'retry_after_s')::int
     - extract(epoch from ((((select day from today) + 1)::timestamp at time zone 'Asia/Dubai') - now()))
   ) <= 2 from refused),
  'that wait ends at midnight in the UAE'
);
select is(
  (select spent_micro_usd from public.translate_days where day = (select day from today)),
  1000::bigint,
  'a refused call reserves nothing'
);
select results_eq(
  $$ select calls, refused from public.translate_days
     where day = (now() at time zone 'Asia/Dubai')::date $$,
  $$ values (2, 1) $$,
  'the day counts calls allowed and refused'
);

select is(
  public.translate_settle((select day from today), 400, 50),
  '{"ok": true}'::jsonb,
  'a call that cost less than its reservation is settled'
);
select is(
  (select spent_micro_usd from public.translate_days where day = (select day from today)),
  650::bigint,
  'settling gives back what the call did not cost'
);
select is(
  public.translate_reserve(350, 1000) -> 'ok',
  'true'::jsonb,
  'what was given back can be reserved again'
);
select lives_ok(
  $$ select public.translate_settle((now() at time zone 'Asia/Dubai')::date, 10, 60) $$,
  'a call that cost more than its reservation is settled'
);
select is(
  (select spent_micro_usd from public.translate_days where day = (select day from today)),
  1050::bigint,
  'settling counts the extra cost'
);
select lives_ok(
  $$ select public.translate_settle((now() at time zone 'Asia/Dubai')::date, 1000000, 0) $$,
  'settling more than was spent is allowed'
);
select is(
  (select spent_micro_usd from public.translate_days where day = (select day from today)),
  0::bigint,
  'the count never goes below nothing'
);

-- Another day is counted on its own row.
insert into public.translate_days (day, spent_micro_usd) values ((select day from today) - 1, 900)
on conflict (day) do update set spent_micro_usd = 900;
select lives_ok(
  $$ select public.translate_settle((now() at time zone 'Asia/Dubai')::date - 1, 900, 100) $$,
  'a late settle for yesterday is allowed'
);
select results_eq(
  $$ select day, spent_micro_usd from public.translate_days
     where day >= (now() at time zone 'Asia/Dubai')::date - 1 order by day $$,
  $$ values ((now() at time zone 'Asia/Dubai')::date - 1, 100::bigint),
            ((now() at time zone 'Asia/Dubai')::date, 0::bigint) $$,
  'it changes only the day it names'
);

select is(public.translate_reserve(-1, 1000), '{"error": "invalid_amount"}'::jsonb, 'a negative amount is refused');
select is(public.translate_reserve(1000001, 100000000), '{"error": "invalid_amount"}'::jsonb, 'an amount over 1 US dollar for one call is refused');
select is(public.translate_reserve(1, 100000001), '{"error": "invalid_amount"}'::jsonb, 'a cap over 100 US dollars is refused');
select is(public.translate_reserve(null, 1000), '{"error": "invalid_amount"}'::jsonb, 'a missing amount is refused');
select is(
  public.translate_settle((select day from today), -1, 0),
  '{"error": "invalid_amount"}'::jsonb,
  'a negative settle is refused'
);
select is(
  (select spent_micro_usd from public.translate_days where day = (select day from today)),
  0::bigint,
  'refused calls change nothing'
);

select * from finish();
rollback;
