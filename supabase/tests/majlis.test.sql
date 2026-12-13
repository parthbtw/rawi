-- Checks of supabase/migrations/20261214020000_majlis.sql with pgTAP. Run
-- against a database that has every migration applied, for example the
-- local stack of apps/web/lib/majlis/tools/local-stack.sh:
--
--   docker exec -i rawi-majlis-db psql -U postgres -v ON_ERROR_STOP=1 \
--     < supabase/tests/majlis.test.sql
--
-- Everything runs in one transaction that is rolled back, so inside it
-- now() does not move: a second send at once is always too soon.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(39);

-- Access: only the web app's server reaches Majlis data.

select ok(
  (select bool_and(c.relrowsecurity)
   from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'majlis\_%'),
  'row level security is on for every Majlis table'
);
select is(
  (select count(*)::int
   from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'majlis\_%'),
  6,
  'the migration makes six Majlis tables'
);
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'public' and tablename like 'majlis\_%'),
  0,
  'the Majlis tables have no policies'
);
select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('anon'), ('authenticated')) as r (role)
    cross join (values ('select'), ('insert'), ('update'), ('delete')) as p (privilege)
    where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'majlis\_%'
      and has_table_privilege(r.role, c.oid, p.privilege)
  ),
  'the public roles have no grants on the Majlis tables'
);
select ok(
  not exists (
    select 1
    from pg_proc f
    join pg_namespace n on n.oid = f.pronamespace
    cross join (values ('anon'), ('authenticated')) as r (role)
    where n.nspname = 'public' and f.proname like 'majlis\_%'
      and has_function_privilege(r.role, f.oid, 'execute')
  ),
  'the public roles cannot run any Majlis function'
);
select ok(
  (select bool_and(has_function_privilege('service_role', f.oid, 'execute'))
   from pg_proc f
   join pg_namespace n on n.oid = f.pronamespace
   where n.nspname = 'public' and f.proname like 'majlis\_%'),
  'the server role can run every Majlis function'
);
select is(
  (select (cmd || ' to ' || roles::text) collate "default" from pg_policies
   where schemaname = 'realtime' and tablename = 'messages'
     and policyname = 'majlis phones receive room broadcasts'),
  'SELECT to {anon,authenticated}',
  'one Realtime policy lets phones receive'
);
select ok(
  (select qual from pg_policies
   where schemaname = 'realtime' and tablename = 'messages'
     and policyname = 'majlis phones receive room broadcasts')
    like '%majlis-%',
  'the policy covers majlis topics only'
);
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'realtime' and tablename = 'messages'
     and cmd in ('INSERT', 'ALL')),
  0,
  'no policy lets a client send Realtime messages'
);

-- Rooms and codes.

delete from public.majlis_rooms;
delete from public.majlis_translation_cache;

create temp table t_room1 as
select public.majlis_create_room(
  array['111111', '222222'], 'majlis-' || repeat('a', 22), repeat('a', 64),
  '  A test majlis  ', array['en'], 500000, 1000
) as r;
create temp table t_room2 as
select public.majlis_create_room(
  array['111111', '222222'], 'majlis-' || repeat('b', 22), repeat('b', 64),
  null, '{}', 500000, 1000
) as r;
create temp view v_ids as
select (select (r #>> '{room,id}')::uuid from t_room1) as room1,
       (select (r #>> '{room,id}')::uuid from t_room2) as room2;

select is((select r #>> '{room,code}' from t_room1), '111111', 'a room takes the first free code');
select is((select r #>> '{room,code}' from t_room2), '222222', 'a code in use is skipped');
select is((select r #>> '{room,title}' from t_room1), 'A test majlis', 'the title is trimmed');
select is(
  public.majlis_create_room(
    array['111111', '222222'], 'majlis-' || repeat('c', 22), repeat('c', 64),
    null, '{}', 500000, 1000
  ) ->> 'error',
  'no_free_code',
  'no room is made when every code is in use'
);

-- Phones.

create temp table t_reader as select gen_random_uuid() as id;

select is(
  public.majlis_join('999999', gen_random_uuid(), 'en', 200, 150, 1000) ->> 'error',
  'not_found',
  'a wrong code finds no room'
);
select ok(
  public.majlis_join('111111', (select id from t_reader), 'ur', 200, 150, 1000) ? 'room',
  'a phone joins with the right code'
);
select is(
  public.majlis_join('111111', gen_random_uuid(), 'en', 200, 150, 1) ->> 'error',
  'room_full',
  'a full room refuses a new phone'
);
select ok(
  public.majlis_join('111111', (select id from t_reader), 'ur', 200, 150, 1) ? 'room',
  'a phone that joined before can come back to a full room'
);

-- Lines: only the host sends, at the room's pace, and spending is capped.

select is(
  public.majlis_begin_lines(
    (select room1 from v_ids), repeat('f', 64), array[0], array['سطر'],
    1000, 1000000000, 4000, 150, 400, 80
  ) ->> 'error',
  'forbidden',
  'a wrong host token cannot send'
);

create temp table t_begin as
select public.majlis_begin_lines(
  (select room1 from v_ids), repeat('a', 64), array[0], array['سطر'],
  1000, 1000000000, 4000, 150, 400, 80
) as b;

select is((select b -> 'langs' from t_begin), '["en", "ur"]'::jsonb,
  'lines are translated into the stage language and the phones'' languages');
select is((select (b ->> 'reserved')::bigint from t_begin), 1000::bigint,
  'the worst case of the call is reserved');
select is(
  public.majlis_begin_lines(
    (select room1 from v_ids), repeat('a', 64), array[1], array['سطر آخر'],
    1000, 1000000000, 4000, 150, 400, 80
  ) ->> 'error',
  'too_soon',
  'a second send inside the gap is refused'
);
select is(
  (public.majlis_commit_lines(
    (select room1 from v_ids),
    '[{"seq": 0, "ar": "سطر", "tr": {"en": "A line"}, "terms": [], "src": "mic"}]',
    '[]', 1000, 250
  ) ->> 'inserted')::int,
  1,
  'the line is stored'
);
select is(
  (select spent_micro_usd from public.majlis_rooms where id = (select room1 from v_ids)),
  250::bigint,
  'the reservation is settled to what the call cost'
);
select is(
  (public.majlis_commit_lines(
    (select room1 from v_ids),
    '[{"seq": 0, "ar": "سطر", "tr": {"en": "Another"}, "terms": [], "src": "mic"}]',
    '[]', 0, 0
  ) ->> 'inserted')::int,
  0,
  'a line sent again is not stored twice'
);
select ok(
  not public.majlis_reserve((select room1 from v_ids), 500000, 1000000000),
  'a room cannot reserve past its cap'
);
select ok(
  public.majlis_reserve((select room1 from v_ids), 1000, 1000000000),
  'a room can reserve within its cap'
);
select ok(
  not public.majlis_reserve((select room1 from v_ids), 1000, 0),
  'no room can reserve past the day cap'
);
select is(
  (select spent_micro_usd from public.majlis_rooms where id = (select room1 from v_ids)),
  1250::bigint,
  'a reservation refused by the day cap leaves the room as it was'
);

-- Late joiners: one request at a time translates a language.

select is(
  public.majlis_begin_backfill(
    (select room1 from v_ids), (select id from t_reader), 'hi', 40, 30
  ) -> 'todo',
  '[{"seq": 0, "ar": "سطر"}]'::jsonb,
  'a phone gets the earlier lines that lack its language'
);
select is(
  public.majlis_begin_backfill(
    (select room1 from v_ids), (select id from t_reader), 'hi', 40, 30
  ) ->> 'busy',
  'true',
  'a second request waits while the first one holds the work'
);

-- Host actions and the purge.

select is(
  public.majlis_host_action((select room1 from v_ids), repeat('f', 64), 'save') ->> 'error',
  'forbidden',
  'a wrong host token cannot save the room'
);
select ok(
  (public.majlis_host_action((select room1 from v_ids), repeat('a', 64), 'save')
    #> '{room,expires_at}') = 'null'::jsonb,
  'a saved room has no deletion time'
);

update public.majlis_rooms
set created_at = now() - interval '25 hours',
  code_expires_at = now() - interval '1 hour'
where id = (select room1 from v_ids);
update public.majlis_rooms
set created_at = now() - interval '25 hours',
  code_expires_at = now() - interval '1 hour',
  expires_at = now() - interval '1 hour'
where id = (select room2 from v_ids);
insert into public.majlis_translation_cache (text_key, lang, text_out, used_at)
values ('مقطع قديم', 'en', 'An old clip line', now() - interval '23 hours 50 minutes'),
       ('مقطع منسي', 'en', 'A forgotten clip line', now() - interval '25 hours');

select is(
  public.majlis_cache_get(array['مقطع قديم'], array['en', 'hi']),
  '{"مقطع قديم": {"en": "An old clip line"}}'::jsonb,
  'a stored clip translation is found'
);

create temp table t_purge as select public.majlis_purge() as p;

select is((select (p ->> 'rooms')::int from t_purge), 1, 'the purge deletes the room past its time');
select ok(
  not exists (select 1 from public.majlis_rooms where id = (select room2 from v_ids)),
  'the unsaved room is gone'
);
select results_eq(
  $$ select code, line_count from public.majlis_rooms
     where id = (select room1 from v_ids) $$,
  $$ values (null::text, 1) $$,
  'the saved room keeps its lines and frees its code'
);
select is(
  (select count(*)::int from public.majlis_readers where room_id = (select room1 from v_ids)),
  0,
  'the saved room no longer keeps its phones'
);
select results_eq(
  $$ select text_key from public.majlis_translation_cache order by text_key $$,
  $$ values ('مقطع قديم'::text) $$,
  'a clip translation looked up in the last day stays, an older one goes'
);
select is(
  public.majlis_host_action((select room1 from v_ids), repeat('a', 64), 'delete') ->> 'deleted',
  'true',
  'the host can delete a saved room'
);

select * from finish();
rollback;
