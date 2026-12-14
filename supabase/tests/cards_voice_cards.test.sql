-- Checks of supabase/migrations/20261214010000_cards_voice_cards.sql with
-- pgTAP. Run against a database that has every migration applied, for
-- example with `supabase test db`, or with psql as shown in
-- apps/web/lib/voicecard/README.md. Everything runs in one transaction
-- that is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(41);

-- Cards already in the database, so the counts below also hold on a
-- database that is not empty.
create temp table cards_before on commit drop as
  select count(*)::int as n from public.voice_cards;

select has_table('public', 'voice_cards', 'the voice_cards table exists');
select is(
  (select relrowsecurity from pg_class where oid = 'public.voice_cards'::regclass),
  true,
  'row level security is on'
);
select is(
  (select count(*)::int from pg_policies where tablename = 'voice_cards'),
  0,
  'the table has no policies'
);
select ok(
  not has_table_privilege('anon', 'public.voice_cards', 'select')
    and not has_table_privilege('anon', 'public.voice_cards', 'insert')
    and not has_table_privilege('authenticated', 'public.voice_cards', 'select')
    and not has_table_privilege('authenticated', 'public.voice_cards', 'delete'),
  'the public roles have no grants on the table'
);
select ok(
  has_table_privilege('service_role', 'public.voice_cards', 'select')
    and has_table_privilege('service_role', 'public.voice_cards', 'insert')
    and has_table_privilege('service_role', 'public.voice_cards', 'update')
    and has_table_privilege('service_role', 'public.voice_cards', 'delete'),
  'the server role can read and write the table'
);

select results_eq(
  $$ select public, file_size_limit, allowed_mime_types
     from storage.buckets where id = 'voice-cards' $$,
  $$ values (false, 2097152::bigint, array['audio/wav']) $$,
  'the voice-cards bucket is private, 2 MiB, WAV only'
);
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and (qual like '%voice-cards%' or with_check like '%voice-cards%')),
  0,
  'no storage policy opens the voice-cards bucket'
);

-- A helper that inserts one valid uploading card with some fields changed.
-- Only the named columns are inserted, so the others take their defaults,
-- and a field set to null is inserted as null.
create function pg_temp.card(overrides jsonb default '{}'::jsonb) returns uuid
language plpgsql as $fn$
declare
  new_id uuid := coalesce((overrides ->> 'id')::uuid, gen_random_uuid());
  fields jsonb := jsonb_build_object(
    'id', new_id,
    'consent_given', true,
    'consent_version', '2026-12-14.1',
    'consent_language', 'ar',
    'owner_token_hash', encode(sha256(convert_to(new_id::text, 'UTF8')), 'hex'),
    'speaker_name', 'Test speaker',
    'place', 'Test place',
    'whatsapp', null,
    'model_id', 'parthbtw/rawi-emirati-asr',
    'lines', '[{"id":0,"start":0.1,"end":2.4,"text_ar":"x"}]'::jsonb,
    'audio_path', 'cards/' || new_id::text || '.wav'
  ) || overrides;
  columns text := (select string_agg(quote_ident(key), ', ') from jsonb_object_keys(fields) as key);
begin
  execute format(
    'insert into public.voice_cards (%s) select %s from jsonb_populate_record(null::public.voice_cards, $1)',
    columns, columns
  ) using fields;
  return new_id;
end
$fn$;

select lives_ok(
  $$ select pg_temp.card('{"id": "00000000-0000-4000-8000-0000000000a1"}') $$,
  'a card with consent can be stored'
);
select is(
  (select status from public.voice_cards where id = '00000000-0000-4000-8000-0000000000a1'),
  'uploading',
  'a new card starts as uploading'
);

-- Consent comes first: no row without it.
select throws_ok(
  $$ select pg_temp.card('{"consent_given": false}') $$,
  '23514', null, 'consent_given false is refused'
);
select throws_ok(
  $$ select pg_temp.card('{"consent_given": null}') $$,
  '23502', null, 'a missing consent is refused'
);
select throws_ok(
  $$ select pg_temp.card('{"consent_version": null}') $$,
  '23502', null, 'a missing consent version is refused'
);
select throws_ok(
  $$ select pg_temp.card('{"consent_language": "fr"}') $$,
  '23514', null, 'a consent language other than ar or en is refused'
);

select throws_ok(
  $$ select pg_temp.card('{"speaker_name": "   "}') $$,
  '23514', null, 'a blank name is refused'
);
select throws_ok(
  $$ select pg_temp.card('{"owner_token_hash": "not-a-hash"}') $$,
  '23514', null, 'an owner token hash that is not 64 hex digits is refused'
);
select throws_ok(
  $$ select pg_temp.card('{"whatsapp": "+971501234567"}') $$,
  '23514', null, 'a WhatsApp number with a plus sign is refused'
);
select lives_ok(
  $$ select pg_temp.card('{"whatsapp": "971501234567"}') $$,
  'a WhatsApp number in international digits is stored'
);
select throws_ok(
  $$ select pg_temp.card('{"audio_path": "cards/other.wav"}') $$,
  '23514', null, 'the audio path must be cards/{id}.wav'
);
select throws_ok(
  $$ select pg_temp.card('{"lines": []}') $$,
  '23514', null, 'a card needs at least one line'
);
select throws_ok(
  $$ select pg_temp.card('{"lines": {"id": 0}}') $$,
  '23514', null, 'lines must be an array'
);
select throws_ok(
  $$ select pg_temp.card('{"status": "published"}') $$,
  '23514', null, 'a card cannot be published without published_at'
);
select throws_ok(
  $$ select pg_temp.card(jsonb_build_object('status', 'published', 'published_at', now())) $$,
  '23514', null, 'a card cannot be published without its audio size, length and pattern'
);
select lives_ok(
  $$ select pg_temp.card(jsonb_build_object(
       'status', 'published', 'published_at', now(), 'audio_bytes', 320044,
       'duration', 10.0, 'pattern', '{"version": 1, "columns": []}'::jsonb)) $$,
  'a complete card can be published'
);
select throws_ok(
  $$ select pg_temp.card('{"duration": 61}') $$,
  '23514', null, 'a recording longer than 60.5 seconds is refused'
);
select throws_ok(
  $$ select pg_temp.card('{"audio_bytes": 2097153}') $$,
  '23514', null, 'audio larger than the bucket limit is refused'
);

-- The public roles cannot reach the rows even through a mistaken grant
-- path: switch to anon and try.
set local role anon;
select throws_ok(
  $$ select count(*) from public.voice_cards $$,
  '42501', null, 'anon cannot read cards'
);
reset role;

select is(
  (select count(*)::int from public.voice_cards) - (select n from cards_before),
  3,
  'only the valid cards were stored'
);

-- The caps on new cards: 200 a day and 400 in all, checked in the insert.
select has_trigger(
  'public', 'voice_cards', 'voice_cards_within_limits',
  'every insert checks the caps on new cards'
);
select ok(
  not has_function_privilege('anon', 'public.voice_cards_within_limits()', 'execute')
    and not has_function_privilege('authenticated', 'public.voice_cards_within_limits()', 'execute'),
  'the public roles cannot run the check of the caps'
);
select columns_are(
  'public', 'voice_card_creations', array['created_at'],
  'the times of new cards hold nothing else about a card'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.voice_card_creations'::regclass)
    and not has_table_privilege('anon', 'public.voice_card_creations', 'select')
    and not has_table_privilege('authenticated', 'public.voice_card_creations', 'select'),
  'the times of new cards are closed to the public roles'
);

-- Cards made in the last day, as the check counts them.
create function pg_temp.made_today() returns integer language sql as $fn$
  select count(*)::int from public.voice_card_creations
  where created_at >= now() - interval '1 day'
$fn$;
-- A card made two days ago: its time no longer counts for today.
create function pg_temp.old_card() returns uuid language plpgsql as $fn$
declare
  new_id uuid := pg_temp.card(jsonb_build_object('created_at', now() - interval '2 days'));
begin
  update public.voice_card_creations set created_at = now() - interval '2 days'
  where created_at >= now() - interval '1 day';
  return new_id;
end
$fn$;

select lives_ok(
  $$ select pg_temp.card() from generate_series(1, 200 - pg_temp.made_today()) $$,
  'cards are stored up to 200 in a day'
);
select throws_ok(
  $$ select pg_temp.card() $$,
  'PT429', 'voice_cards_full', 'the 201st card of the day is refused'
);
delete from public.voice_cards where id in (select id from public.voice_cards limit 5);
select throws_ok(
  $$ select pg_temp.card() $$,
  'PT429', 'voice_cards_full', 'deleting cards does not make room under the daily cap'
);
-- A day later the daily cap opens again, and older cards still count
-- toward the 400 in all.
update public.voice_card_creations set created_at = now() - interval '2 days';
select is(pg_temp.made_today(), 0, 'the times of new cards older than a day do not count');
select lives_ok(
  $$ select pg_temp.old_card() from generate_series(1, 400 - (select count(*)::int from public.voice_cards)) $$,
  'cards are stored up to 400 in all'
);
select throws_ok(
  $$ select pg_temp.card() $$,
  'PT429', 'voice_cards_full', 'a card past 400 in all is refused, even with none made today'
);
delete from public.voice_cards where id = (select id from public.voice_cards limit 1);
select lives_ok($$ select pg_temp.card() $$, 'a deleted card makes room under the cap in all');
select ok(
  (select count(*) from public.voice_card_creations where created_at < now() - interval '1 day') = 0,
  'the check removes the times of cards older than a day'
);

-- The day is 24 hours long: a time 23 hours old still counts, one 25 hours
-- old does not.
delete from public.voice_cards where id in (select id from public.voice_cards limit 10);
delete from public.voice_card_creations;
insert into public.voice_card_creations (created_at)
  select now() - interval '23 hours' from generate_series(1, 200);
select throws_ok(
  $$ select pg_temp.card() $$,
  'PT429', 'voice_cards_full', 'cards made 23 hours ago still count toward the day'
);
update public.voice_card_creations set created_at = now() - interval '25 hours';
select lives_ok($$ select pg_temp.card() $$, 'cards made 25 hours ago no longer count');

select * from finish();
rollback;
