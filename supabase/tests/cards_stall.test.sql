-- Checks of supabase/migrations/20261217220000_cards_stall.sql with pgTAP.
-- Run against a database that has every migration applied, as
-- cards_voice_cards.test.sql is. Everything runs in one transaction that
-- is rolled back.

begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(21);

select has_column('public', 'voice_cards', 'kind', 'voice_cards has the column kind');
select has_column('public', 'voice_cards', 'offer', 'voice_cards has the column offer');
select col_not_null('public', 'voice_cards', 'kind', 'kind is never null');
select col_default_is('public', 'voice_cards', 'kind', 'person', 'kind is person by default');
select col_is_null('public', 'voice_cards', 'offer', 'offer may be null');

-- The new columns are covered by the table's row level security and
-- grants: still no access for the public keys, full access for the server.
select is(
  (select relrowsecurity from pg_class where oid = 'public.voice_cards'::regclass),
  true,
  'row level security is still on'
);
select is(
  (select count(*)::int from pg_policies where tablename = 'voice_cards'),
  0,
  'the table still has no policies'
);
select ok(
  not has_column_privilege('anon', 'public.voice_cards', 'kind', 'select')
    and not has_column_privilege('anon', 'public.voice_cards', 'offer', 'select')
    and not has_column_privilege('anon', 'public.voice_cards', 'offer', 'insert')
    and not has_column_privilege('authenticated', 'public.voice_cards', 'kind', 'select')
    and not has_column_privilege('authenticated', 'public.voice_cards', 'offer', 'update'),
  'the public roles cannot read or write the new columns'
);
select ok(
  has_column_privilege('service_role', 'public.voice_cards', 'kind', 'select')
    and has_column_privilege('service_role', 'public.voice_cards', 'offer', 'insert')
    and has_column_privilege('service_role', 'public.voice_cards', 'offer', 'update'),
  'the server role can read and write the new columns'
);

-- A helper that inserts one valid uploading card with some fields changed,
-- as in cards_voice_cards.test.sql. Only the named columns are inserted, so
-- the others take their defaults, and a field set to null is inserted as
-- null.
create function pg_temp.card(overrides jsonb default '{}'::jsonb) returns uuid
language plpgsql as $fn$
declare
  new_id uuid := coalesce((overrides ->> 'id')::uuid, gen_random_uuid());
  fields jsonb := jsonb_build_object(
    'id', new_id,
    'consent_given', true,
    'consent_version', '1',
    'consent_language', 'en',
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

-- A card made the way cards were made before this migration is a person
-- card with no offer.
select lives_ok(
  $$ select pg_temp.card('{"id": "00000000-0000-4000-8000-0000000000b1"}') $$,
  'a card that names no kind is stored'
);
select results_eq(
  $$ select kind, offer from public.voice_cards where id = '00000000-0000-4000-8000-0000000000b1' $$,
  $$ values ('person'::text, null::text) $$,
  'a card that names no kind is a person card without an offer'
);

select lives_ok(
  $$ select pg_temp.card('{"id": "00000000-0000-4000-8000-0000000000b2", "kind": "stall",
       "speaker_name": "Example date stall", "offer": "Fresh dates", "consent_version": "stall-1"}') $$,
  'a stall card with what it sells is stored'
);
select results_eq(
  $$ select kind, speaker_name, offer from public.voice_cards
     where id = '00000000-0000-4000-8000-0000000000b2' $$,
  $$ values ('stall'::text, 'Example date stall'::text, 'Fresh dates'::text) $$,
  'a stall card keeps its business name and what it sells'
);

select throws_ok(
  $$ select pg_temp.card('{"kind": "stall"}') $$,
  '23514', null, 'a stall card without what it sells is refused'
);
select throws_ok(
  $$ select pg_temp.card('{"offer": "Fresh dates"}') $$,
  '23514', null, 'a person card with an offer is refused'
);
select throws_ok(
  $$ select pg_temp.card('{"kind": "shop"}') $$,
  '23514', null, 'a kind other than person or stall is refused'
);
select throws_ok(
  $$ select pg_temp.card('{"kind": null}') $$,
  '23502', null, 'a null kind is refused'
);
select throws_ok(
  $$ select pg_temp.card('{"kind": "stall", "offer": "   "}') $$,
  '23514', null, 'a blank offer is refused'
);
select lives_ok(
  format(
    $$ select pg_temp.card('{"kind": "stall", "offer": "%s"}') $$,
    repeat('d', 80)
  ),
  'an offer of 80 characters is stored'
);
select throws_ok(
  format(
    $$ select pg_temp.card('{"kind": "stall", "offer": "%s"}') $$,
    repeat('d', 81)
  ),
  '23514', null, 'an offer of 81 characters is refused'
);

-- A stall card is published like any card.
select lives_ok(
  $$ update public.voice_cards
     set status = 'published', published_at = now(), audio_bytes = 44,
         duration = 1.5, pattern = '{"version": 1, "columns": []}'::jsonb
     where id = '00000000-0000-4000-8000-0000000000b2' $$,
  'a stall card can be published'
);

select * from finish();
rollback;
