-- Checks of supabase/migrations/20261214020000_majlis.sql and the Majlis
-- migrations after it, with pgTAP. Run against a database that has every
-- migration applied, for example the local stack of
-- apps/web/lib/majlis/tools/local-stack.sh:
--
--   docker exec -i rawi-majlis-db psql -U postgres -v ON_ERROR_STOP=1 \
--     < supabase/tests/majlis.test.sql
--
-- Everything runs in one transaction that is rolled back, so inside it
-- now() does not move: a second send at once is always too soon.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(111);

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
select ok(
  (select qual from pg_policies
   where schemaname = 'realtime' and tablename = 'messages'
     and policyname = 'majlis phones receive room broadcasts')
    like '%extension = ''broadcast''%',
  'the policy covers broadcast messages only, not presence'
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
-- Two joins at the same moment need two sessions, so
-- apps/web/lib/majlis/tools/join-race-check.sh checks them. Here: a join
-- locks its room before it counts the readers.
select ok(
  pg_get_functiondef('public.majlis_join(text, uuid, text, integer, integer, integer)'::regprocedure)
    ~* 'for no key update',
  'a join locks its room first, so two phones cannot both take the last place'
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

create temp table t_room3 as
select public.majlis_create_room(
  array['333333'], 'majlis-' || repeat('d', 22), repeat('d', 64),
  null, array['en'], 500, 1000
) as r;
create temp view v_room3 as select (r #>> '{room,id}')::uuid as id from t_room3;

select is(
  (public.majlis_begin_lines(
    (select id from v_room3), repeat('d', 64), array[0], array['نص'],
    1000, 1000000000, 4000, 150, 400, 80
  ) ->> 'reserved')::bigint,
  0::bigint,
  'a reservation the room''s cap refused is not reported as made'
);
select is(
  (select spent_micro_usd from public.majlis_rooms where id = (select id from v_room3)),
  0::bigint,
  'the refused reservation leaves the room as it was'
);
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

-- The pace also counts from the last delivery, so a send whose translation
-- took long still keeps the next broadcast one gap away.
update public.majlis_rooms set last_line_at = now() - interval '10 seconds'
where id = (select room1 from v_ids);
select public.majlis_commit_lines((select room1 from v_ids), '[]', '[]', 0, 0);
select is(
  (select last_line_at from public.majlis_rooms where id = (select room1 from v_ids)),
  now(),
  'storing lines marks the room''s last line, even when the send began long before'
);
create temp table t_after_delivery as
select public.majlis_begin_lines(
  (select room1 from v_ids), repeat('a', 64), array[1], array['سطر آخر'],
  1000, 1000000000, 4000, 150, 400, 80
) as b;
select is(
  (select b ->> 'error' from t_after_delivery),
  'too_soon',
  'a send inside the gap after a delivery is refused'
);
select is(
  (select (b ->> 'retry_after_ms')::int from t_after_delivery),
  400,
  'the refusal asks to wait the whole gap from the delivery'
);
update public.majlis_rooms set last_line_at = now() - interval '401 milliseconds'
where id = (select room1 from v_ids);
create temp table t_gap_passed as
select public.majlis_begin_lines(
  (select room1 from v_ids), repeat('a', 64), array[1], array['سطر آخر'],
  0, 1000000000, 4000, 150, 400, 80
) as b;
select ok(
  (select (b ->> 'error') is null and (b ? 'topic') from t_gap_passed),
  'a send once the gap after a delivery has passed goes ahead'
);
update public.majlis_rooms set last_line_at = now() + interval '1 second'
where id = (select room1 from v_ids);
select public.majlis_commit_lines((select room1 from v_ids), '[]', '[]', 0, 0);
select is(
  (select last_line_at from public.majlis_rooms where id = (select room1 from v_ids)),
  now() + interval '1 second',
  'storing lines never moves the room''s last line back'
);
update public.majlis_rooms set last_line_at = now() where id = (select room1 from v_ids);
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

create temp table t_claim as
select public.majlis_begin_backfill(
  (select room1 from v_ids), (select id from t_reader), 'hi', 40, 30
) as answer;
select is(
  (select answer -> 'todo' from t_claim),
  '[{"seq": 0, "ar": "سطر"}]'::jsonb,
  'a phone gets the earlier lines that lack its language'
);
select is(
  (select (answer ->> 'claimed_at')::timestamptz from t_claim),
  (select (backfill_claims ->> 'hi')::timestamptz
   from public.majlis_rooms where id = (select room1 from v_ids)),
  'the request gets the time of its claim'
);
select is(
  public.majlis_begin_backfill(
    (select room1 from v_ids), (select id from t_reader), 'hi', 40, 30
  ) ->> 'busy',
  'true',
  'a second request waits while the first one holds the work'
);
select is(
  public.majlis_begin_backfill(
    (select room1 from v_ids), (select id from t_reader), 'en', 40, 30
  ) -> 'todo',
  '[]'::jsonb,
  'lines that have the language are not asked for again'
);
-- A claim that ran out while its request still worked: another request
-- takes the language, and the first request ending leaves that claim alone.
update public.majlis_rooms
set backfill_claims = jsonb_build_object('hi', now() - interval '61 seconds')
where id = (select room1 from v_ids);
create temp table t_newer as
select public.majlis_begin_backfill(
  (select room1 from v_ids), (select id from t_reader), 'hi', 40, 60
) as answer;
select is(
  (select answer -> 'todo' from t_newer),
  '[{"seq": 0, "ar": "سطر"}]'::jsonb,
  'another request takes a claim that ran out'
);
select public.majlis_add_translations(
  (select room1 from v_ids), 'hi', '[]', 0, 0, now() - interval '61 seconds'
);
select is(
  (select (backfill_claims ->> 'hi')::timestamptz
   from public.majlis_rooms where id = (select room1 from v_ids)),
  (select (answer ->> 'claimed_at')::timestamptz from t_newer),
  'the older request ending leaves the newer claim in place'
);
-- Each language has its own claim: Hindi being worked on does not hold up
-- Urdu, and the Hindi request ending leaves the Urdu claim alone.
create temp table t_urdu as
select public.majlis_begin_backfill(
  (select room1 from v_ids), (select id from t_reader), 'ur', 40, 60
) as answer;
select is(
  (select answer -> 'todo' from t_urdu),
  '[{"seq": 0, "ar": "سطر"}]'::jsonb,
  'a claim on one language does not hold another language'
);
create temp table t_spent as
select spent_micro_usd as before from public.majlis_rooms where id = (select room1 from v_ids);
select public.majlis_reserve((select room1 from v_ids), 100, 1000000000);
select is(
  (public.majlis_add_translations(
    (select room1 from v_ids), 'hi', '[{"seq": 0, "text_out": "पंक्ति"}]', 100, 30,
    (select (answer ->> 'claimed_at')::timestamptz from t_newer)
  ) ->> 'updated')::int,
  1,
  'a late translation is added to the line'
);
select is(
  (select spent_micro_usd from public.majlis_rooms where id = (select room1 from v_ids))
    - (select before from t_spent),
  30::bigint,
  'adding translations settles the call to what it cost'
);
select ok(
  not ((select backfill_claims from public.majlis_rooms where id = (select room1 from v_ids)) ? 'hi'),
  'adding translations ends the request''s own claim on the language'
);
select is(
  (select (backfill_claims ->> 'ur')::timestamptz
   from public.majlis_rooms where id = (select room1 from v_ids)),
  (select (answer ->> 'claimed_at')::timestamptz from t_urdu),
  'ending one language''s claim leaves another language''s claim in place'
);
select public.majlis_add_translations(
  (select room1 from v_ids), 'hi', '[{"seq": 0, "text_out": "दूसरा"}]', 0, 0, null
);
select is(
  (select translations ->> 'hi' from public.majlis_lines
   where room_id = (select room1 from v_ids) and seq = 0),
  'पंक्ति',
  'a translation already there is not replaced'
);
select is(
  jsonb_array_length(public.majlis_begin_lines(
    (select room1 from v_ids), repeat('a', 64), array[0], array['سطر'],
    1000, 1000000000, 4000, 150, 400, 80
  ) -> 'existing'),
  1,
  'a line sent again comes back as stored, without waiting for the gap'
);

-- Questions: the host decides, and phones see only approved ones.

select is(
  public.majlis_begin_question(
    (select room1 from v_ids), (select id from t_reader), 3, 200, 0, 1000000000
  ) ->> 'reserved',
  '0',
  'a phone that joined may ask a question'
);
create temp table t_question as
select (public.majlis_commit_question(
  (select room1 from v_ids), (select id from t_reader), 'en', 'Why?', 'لماذا؟', 0, 0
) ->> 'id')::uuid as id;

select is(
  public.majlis_room_public((select room1 from v_ids), 150) -> 'questions',
  '[]'::jsonb,
  'phones do not see a question the host has not approved'
);
select is(
  public.majlis_host_view((select room1 from v_ids), repeat('f', 64), 150) ->> 'error',
  'forbidden',
  'a wrong host token cannot open the host''s view'
);
select is(
  jsonb_array_length(
    public.majlis_host_view((select room1 from v_ids), repeat('a', 64), 150) -> 'questions'
  ),
  1,
  'the host sees the question'
);
select is(
  public.majlis_decide_question(
    (select room1 from v_ids), repeat('f', 64), (select id from t_question), 'approved'
  ) ->> 'error',
  'forbidden',
  'a wrong host token cannot approve a question'
);
select is(
  public.majlis_decide_question(
    (select id from v_room3), repeat('d', 64), (select id from t_question), 'approved'
  ) ->> 'error',
  'question_not_found',
  'the host of another room cannot approve the question'
);
select is(
  public.majlis_decide_question(
    (select room1 from v_ids), repeat('a', 64), (select id from t_question), 'approved'
  ) #>> '{question,status}',
  'approved',
  'the host approves the question'
);
select is(
  public.majlis_room_public((select room1 from v_ids), 150) #>> '{questions,0,text}',
  'Why?',
  'phones see the approved question'
);

-- Clip translations: each room keeps its own.

select public.majlis_commit_lines(
  (select id from v_room3), '[]',
  '[{"text_key": "سطر مقطع", "lang": "en", "text_out": "A clip line"}]', 0, 0
);
select public.majlis_cache_put(
  (select id from v_room3),
  '[{"text_key": "سطر ثان", "lang": "en", "text_out": "A second clip line"}]', 0, 0
);
select is(
  (select count(*)::int from public.majlis_translation_cache
   where text_key in ('سطر مقطع', 'سطر ثان') and room_id = (select id from v_room3)),
  2,
  'clip translations are kept for the room that made them'
);
update public.majlis_translation_cache
set used_at = now() - interval '5 hours'
where room_id = (select id from v_room3) and text_key = 'سطر مقطع';
select public.majlis_commit_lines(
  (select id from v_room3), '[]',
  '[{"text_key": "سطر مقطع", "lang": "en", "text_out": "A clip line, again"}]', 0, 0
);
select is(
  (select text_out from public.majlis_translation_cache
   where room_id = (select id from v_room3) and text_key = 'سطر مقطع' and lang = 'en'),
  'A clip line, again',
  'a newer clip translation replaces the room''s older one'
);
select is(
  (select used_at from public.majlis_translation_cache
   where room_id = (select id from v_room3) and text_key = 'سطر مقطع' and lang = 'en'),
  now(),
  'a newer clip translation counts as a fresh use'
);
create temp table t_spent3 as
select spent_micro_usd as before from public.majlis_rooms where id = (select id from v_room3);
select public.majlis_reserve((select id from v_room3), 100, 1000000000);
select public.majlis_cache_put(
  (select id from v_room3),
  '[{"text_key": "سطر ثالث", "lang": "en", "text_out": "A third clip line"}]', 100, 25
);
select is(
  (select spent_micro_usd from public.majlis_rooms where id = (select id from v_room3))
    - (select before from t_spent3),
  25::bigint,
  'preparing a clip settles its call to what it cost'
);
select is(
  (select count(*)::int from public.majlis_translation_cache
   where room_id = (select id from v_room3) and pinned),
  0,
  'clip translations a host makes are never pinned'
);
insert into public.majlis_translation_cache (room_id, text_key, lang, text_out, pinned, used_at)
values (null, 'تحية الضيوف', 'en', 'Greeting the guests', true, now()),
       (null, 'ترحيب قديم', 'en', 'An old welcome', true, now() - interval '30 days');
select is(
  public.majlis_cache_get((select room1 from v_ids), array['سطر مقطع', 'تحية الضيوف'], array['en']),
  '{"تحية الضيوف": {"en": "Greeting the guests"}}'::jsonb,
  'a room finds shared pinned translations but never another room''s'
);
-- The third room has its own row for a line that also has a shared one.
-- The second room has rows the third must never see or touch, one of them
-- for that same line.
insert into public.majlis_translation_cache (room_id, text_key, lang, text_out, used_at)
values ((select id from v_room3), 'تحية الضيوف', 'en', 'The room''s own greeting', now()),
       ((select room2 from v_ids), 'تحية الضيوف', 'en', 'Another room''s greeting',
        now() - interval '10 hours'),
       ((select room2 from v_ids), 'سطر غرفة أخرى', 'en', 'Another room''s line',
        now() - interval '10 hours');
select is(
  public.majlis_cache_get((select id from v_room3), array['تحية الضيوف', 'سطر غرفة أخرى'], array['en']),
  '{"تحية الضيوف": {"en": "Greeting the guests"}}'::jsonb,
  'a shared pinned translation wins over the room''s own'
);
select ok(
  (select max(used_at) from public.majlis_translation_cache
   where room_id = (select room2 from v_ids))
    < now() - interval '9 hours',
  'looking up a room''s translations touches no other room''s rows'
);

-- Caps, limits and states, on the third room.

create temp table t_left as
select cap_micro_usd - spent_micro_usd as amount
from public.majlis_rooms where id = (select id from v_room3);
select ok(
  public.majlis_reserve((select id from v_room3), (select amount from t_left), 1000000000),
  'a room may reserve up to exactly its cap'
);
select public.majlis_settle((select id from v_room3), (select amount from t_left), 0);
select ok(
  public.majlis_reserve(
    (select id from v_room3), 1,
    (select spent_micro_usd + 1 from public.majlis_days
     where day = (now() at time zone 'utc')::date)
  ),
  'a room may reserve up to exactly the day cap'
);
select public.majlis_settle((select id from v_room3), 1, 0);
select ok(
  public.majlis_reserve((select id from v_room3), 0, 0),
  'reserving nothing always succeeds'
);
create temp table t_day as
select spent_micro_usd as before from public.majlis_days
where day = (now() at time zone 'utc')::date;
select public.majlis_reserve((select id from v_room3), 100, 1000000000);
select public.majlis_settle((select id from v_room3), 100, 40);
select is(
  (select spent_micro_usd from public.majlis_days where day = (now() at time zone 'utc')::date)
    - (select before from t_day),
  40::bigint,
  'settling charges the day what the call cost'
);

select public.majlis_join('333333', gen_random_uuid(), 'hi', 200, 150, 1000);
select public.majlis_join('333333', gen_random_uuid(), 'ar', 200, 150, 1000);
insert into public.majlis_readers (room_id, reader_id, lang, last_seen_at)
values ((select id from v_room3), gen_random_uuid(), 'ur', now() - interval '10 minutes');
select public.majlis_cache_put(
  (select id from v_room3),
  '[{"text_key": "سطر مقطع", "lang": "hi", "text_out": "एक क्लिप पंक्ति"}]', 0, 0
);
update public.majlis_rooms set last_line_at = null where id = (select id from v_room3);
create temp table t_begin3 as
select public.majlis_begin_lines(
  (select id from v_room3), repeat('d', 64), array[7], array['سطر مقطع'],
  100, 1000000000, 4000, 150, 400, 1
) as b;
select is(
  (select b -> 'langs' from t_begin3),
  '["en", "hi"]'::jsonb,
  'Arabic readers and phones gone quiet add no language'
);
select is(
  (select (b ->> 'phones')::int from t_begin3),
  2,
  'only phones seen recently count'
);
-- The free plan's limit counts for the whole project, so the pace does too.
-- Here: 3 phones seen lately in open rooms (2 in this room, 1 in room 1),
-- plus 2 for each room sending (this room and room 1), at 1 message a second.
select is(
  (select (b ->> 'gap_ms')::int from t_begin3),
  7000,
  'the gap between broadcasts grows with the phones of every open room and each room sending'
);
select is(
  (select (b ->> 'reserved')::bigint from t_begin3),
  0::bigint,
  'a clip line already translated for its room reserves nothing'
);

create temp table t_pace_saved as
select id, status, expires_at, last_line_at from public.majlis_rooms
where id in ((select room1 from v_ids), (select room2 from v_ids));
create temp table t_reader_saved as
select room_id, reader_id, last_seen_at from public.majlis_readers
where reader_id = (select id from t_reader);
create function pg_temp.room3_gap() returns integer language sql as $$
  select (public.majlis_begin_lines(
    (select id from v_room3), repeat('d', 64), array[20], array['نص'],
    0, 1000000000, 4000, 150, 400, 1
  ) ->> 'gap_ms')::integer;
$$;

update public.majlis_rooms set last_line_at = null where id = (select id from v_room3);
update public.majlis_rooms set status = 'ended' where id = (select room1 from v_ids);
select is(pg_temp.room3_gap(), 4000, 'phones and lines of an ended room do not count toward the pace');
update public.majlis_rooms set status = 'open' where id = (select room1 from v_ids);

update public.majlis_rooms set last_line_at = null where id = (select id from v_room3);
update public.majlis_rooms set expires_at = now() - interval '1 second'
where id = (select room1 from v_ids);
select is(pg_temp.room3_gap(), 4000, 'phones and lines of a room past its end time do not count');
update public.majlis_rooms m set expires_at = t.expires_at
from t_pace_saved t where m.id = t.id;

update public.majlis_rooms set last_line_at = null where id = (select id from v_room3);
update public.majlis_rooms set last_line_at = now() - interval '151 seconds'
where id = (select room1 from v_ids);
select is(pg_temp.room3_gap(), 5000, 'an open room that sent no line lately adds only its phones');
update public.majlis_rooms m set last_line_at = t.last_line_at
from t_pace_saved t where m.id = t.id;

update public.majlis_rooms set last_line_at = null where id = (select id from v_room3);
update public.majlis_readers set last_seen_at = now() - interval '10 minutes'
where reader_id = (select id from t_reader);
select is(pg_temp.room3_gap(), 6000, 'phones gone quiet in another room do not count');
update public.majlis_readers r set last_seen_at = t.last_seen_at
from t_reader_saved t where r.room_id = t.room_id and r.reader_id = t.reader_id;

update public.majlis_rooms set last_line_at = null where id = (select id from v_room3);
update public.majlis_rooms set last_line_at = now() where id = (select room2 from v_ids);
select is(
  pg_temp.room3_gap(), 9000,
  'each room sending adds its big screen and its broadcast, even with no phones'
);
update public.majlis_rooms m set last_line_at = t.last_line_at
from t_pace_saved t where m.id = t.id;
update public.majlis_rooms set last_line_at = null where id = (select id from v_room3);
create temp table t_begin3b as
select public.majlis_begin_lines(
  (select id from v_room3), repeat('d', 64), array[7], array['سطر غرفة أخرى', 'تحية الضيوف'],
  0, 1000000000, 4000, 150, 400, 1
) as b;
select ok(
  not ((select b -> 'cached' from t_begin3b) ? 'سطر غرفة أخرى'),
  'sending lines never uses another room''s clip translation'
);
select is(
  (select b -> 'cached' -> 'تحية الضيوف' ->> 'en' from t_begin3b),
  'Greeting the guests',
  'sending lines uses a shared pinned translation, before the room''s own'
);

update public.majlis_rooms set last_line_at = null where id = (select id from v_room3);
select is(
  public.majlis_begin_lines(
    (select id from v_room3), repeat('d', 64), array[8], array['نص'],
    0, 1000000000, 0, 150, 400, 80
  ) ->> 'error',
  'line_limit',
  'a room takes no lines past its limit'
);
update public.majlis_rooms set status = 'ended' where id = (select id from v_room3);
select is(
  public.majlis_begin_lines(
    (select id from v_room3), repeat('d', 64), array[8], array['نص'],
    0, 1000000000, 4000, 150, 400, 80
  ) ->> 'error',
  'ended',
  'an ended room takes no lines'
);
select is(
  public.majlis_begin_question(
    (select id from v_room3), (select id from t_reader), 3, 200, 0, 1000000000
  ) ->> 'error',
  'ended',
  'an ended room takes no questions'
);
update public.majlis_rooms set status = 'open' where id = (select id from v_room3);
select is(
  public.majlis_begin_question(
    (select room1 from v_ids), (select id from t_reader), 1, 200, 0, 1000000000
  ) ->> 'error',
  'reader_limit',
  'a phone cannot ask more than its share of questions'
);
select is(
  public.majlis_begin_question(
    (select room1 from v_ids), (select id from t_reader), 3, 1, 0, 1000000000
  ) ->> 'error',
  'room_limit',
  'a room takes no questions past its limit'
);
select is(
  public.majlis_decide_question(
    (select room1 from v_ids), repeat('a', 64), (select id from t_question), 'rejected'
  ) #>> '{question,status}',
  'approved',
  'a decided question stays decided'
);
select is(
  public.majlis_begin_backfill((select id from v_room3), gen_random_uuid(), 'hi', 40, 30) ->> 'error',
  'not_joined',
  'a phone that never joined gets no earlier lines'
);
select is(
  jsonb_array_length(
    public.majlis_lines_after((select room1 from v_ids), 0, 100, 150) -> 'lines'
  ),
  0,
  'lines after a position leave that position out'
);
select is(
  public.majlis_create_room(
    array['444444'], 'majlis-' || repeat('e', 22), repeat('e', 64), null, '{}', 500, 0
  ) ->> 'error',
  'too_many_rooms',
  'no room starts past the day''s limit'
);
update public.majlis_rooms set code_expires_at = now() - interval '1 minute'
where id = (select id from v_room3);
select is(
  public.majlis_join('333333', gen_random_uuid(), 'en', 200, 150, 1000) ->> 'error',
  'not_found',
  'a code past its time finds no room'
);
update public.majlis_rooms
set code_expires_at = now() + interval '1 hour', expires_at = now() - interval '1 minute',
  last_line_at = null
where id = (select id from v_room3);
select is(
  public.majlis_room_public((select id from v_room3), 150) ->> 'error',
  'not_found',
  'a room past its time is gone for phones'
);
select is(
  public.majlis_begin_lines(
    (select id from v_room3), repeat('d', 64), array[9], array['نص'],
    0, 1000000000, 4000, 150, 400, 80
  ) ->> 'error',
  'not_found',
  'a room past its time takes no lines'
);
update public.majlis_rooms set expires_at = now() + interval '1 day'
where id = (select id from v_room3);
select ok(
  not exists (
    select 1 from pg_policies
    where schemaname = 'realtime' and tablename = 'messages'
      and policyname <> 'majlis phones receive room broadcasts'
      and roles && array['anon', 'authenticated', 'public']::name[]
  ),
  'no other policy lets phones receive Realtime messages'
);
select public.majlis_host_action((select id from v_room3), repeat('d', 64), 'save');
select ok(
  (public.majlis_host_action((select id from v_room3), repeat('d', 64), 'unsave')
    #>> '{room,expires_at}')::timestamptz > now(),
  'a room saved and then unsaved still gets time before it is deleted'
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
insert into public.majlis_translation_cache (room_id, text_key, lang, text_out, used_at)
values ((select room1 from v_ids), 'مقطع قديم', 'en', 'An old clip line',
        now() - interval '25 hours'),
       ((select room1 from v_ids), 'مقطع منسي', 'en', 'A forgotten clip line',
        now() - interval '25 hours');
insert into public.majlis_days (day, spent_micro_usd, rooms_started)
values ((now() at time zone 'utc')::date - 70, 5, 1);

select is(
  public.majlis_cache_get((select room1 from v_ids), array['مقطع قديم'], array['en', 'hi']),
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
  $$ select text_key from public.majlis_translation_cache
     where room_id = (select room1 from v_ids) order by text_key $$,
  $$ values ('مقطع قديم'::text) $$,
  'a clip translation looked up in the last day stays, an older one goes'
);
select ok(
  exists (select 1 from public.majlis_translation_cache where text_key = 'ترحيب قديم'),
  'a pinned shared translation stays however old'
);
select ok(
  exists (select 1 from public.majlis_questions where id = (select id from t_question)),
  'a saved room keeps its approved questions'
);
select ok(
  exists (select 1 from public.majlis_days where day = (now() at time zone 'utc')::date),
  'the purge keeps today''s spending, so the day cap still holds'
);
select ok(
  not exists (
    select 1 from public.majlis_days where day < (now() at time zone 'utc')::date - 62
  ),
  'the purge drops days older than two months'
);
select is(
  public.majlis_host_action((select room1 from v_ids), repeat('a', 64), 'delete') ->> 'deleted',
  'true',
  'the host can delete a saved room'
);
select ok(
  not exists (select 1 from public.majlis_rooms where id = (select room1 from v_ids))
  and not exists (select 1 from public.majlis_lines where room_id = (select room1 from v_ids))
  and not exists (
    select 1 from public.majlis_translation_cache where room_id = (select room1 from v_ids)
  ),
  'a deleted room is gone, with its lines and clip translations'
);

-- Starting a room first clears out rooms past their time.
create temp table t_room5 as
select public.majlis_create_room(
  array['555555'], 'majlis-' || repeat('g', 22), repeat('9', 64), null, '{}', 500, 1000
) as r;
update public.majlis_rooms
set expires_at = now() - interval '1 minute'
where id = (select (r #>> '{room,id}')::uuid from t_room5);
select is(
  public.majlis_create_room(
    array['666666'], 'majlis-' || repeat('h', 22), repeat('8', 64), null, '{}', 500, 1000
  ) #>> '{room,code}',
  '666666',
  'a new room starts'
);
select ok(
  not exists (
    select 1 from public.majlis_rooms where id = (select (r #>> '{room,id}')::uuid from t_room5)
  ),
  'starting a room first deletes the rooms past their time'
);

select * from finish();
rollback;
