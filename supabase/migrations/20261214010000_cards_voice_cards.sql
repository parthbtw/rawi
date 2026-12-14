-- Voice cards. A storyteller or a stall owner records up to 60 seconds,
-- checks the captions, adds a name and a place, agrees to the consent text
-- and publishes a card. The table and the bucket are defined in
-- docs/contract.md section 2.5. Change them only through a PR that updates
-- the contract.

create table public.voice_cards (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),

  -- uploading: the row exists and the browser may be sending the audio.
  -- published: the audio was checked and the card is public.
  status text not null default 'uploading'
    check (status in ('uploading', 'published')),
  published_at timestamptz,

  -- Consent is part of the row, so a name or a voice is never stored
  -- without it. The text the person agreed to is identified by its version
  -- and the language it was shown in.
  consent_given boolean not null check (consent_given),
  consent_version text not null
    check (consent_version ~ '^[a-z0-9][a-z0-9.-]{0,31}$'),
  consent_language text not null check (consent_language in ('ar', 'en')),
  consent_at timestamptz not null default now(),

  -- SHA-256 of the owner's private token, as 64 lowercase hex digits. The
  -- token itself is never stored. It deletes the card and its audio.
  owner_token_hash text not null unique
    check (owner_token_hash ~ '^[0-9a-f]{64}$'),

  speaker_name text not null
    check (char_length(btrim(speaker_name)) between 1 and 60),
  place text
    check (place is null or char_length(btrim(place)) between 1 and 80),
  -- Digits only, full international format without a plus sign, as the
  -- WhatsApp click to chat link needs it.
  whatsapp text check (whatsapp is null or whatsapp ~ '^[1-9][0-9]{7,14}$'),

  model_id text not null check (char_length(btrim(model_id)) between 1 and 200),
  lines jsonb not null
    check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 1 and 60),
  terms text[] not null default '{}',

  audio_path text not null unique,
  audio_bytes integer check (audio_bytes is null or audio_bytes between 44 and 2097152),
  duration double precision
    check (duration is null or (duration > 0 and duration <= 60.5)),
  pattern jsonb check (pattern is null or jsonb_typeof(pattern) = 'object'),

  constraint voice_cards_audio_path_check
    check (audio_path = 'cards/' || id::text || '.wav'),
  constraint voice_cards_published_at_check
    check ((status = 'published') = (published_at is not null)),
  -- A published card has everything the card page shows.
  constraint voice_cards_published_complete_check
    check (
      status <> 'published'
      or (audio_bytes is not null and duration is not null and pattern is not null)
    )
);

comment on table public.voice_cards is
  'A Voice card: one recording of at most 60 seconds with its captions, published under the speaker''s name after consent.';
comment on column public.voice_cards.status is
  'uploading until the server has checked the audio, then published.';
comment on column public.voice_cards.consent_version is
  'Version of the consent text the person agreed to, as named in the web app.';
comment on column public.voice_cards.consent_language is
  'The language the consent text was shown in: ar or en.';
comment on column public.voice_cards.owner_token_hash is
  'SHA-256 of the owner''s private delete token, 64 lowercase hex digits.';
comment on column public.voice_cards.whatsapp is
  'Optional number for the WhatsApp button, digits only in international format.';
comment on column public.voice_cards.model_id is
  'The model_id the speech service reported for the captions.';
comment on column public.voice_cards.lines is
  'Array of card lines as defined in docs/contract.md section 2.5.';
comment on column public.voice_cards.terms is
  'Glossary term ids found in the lines, each once.';
comment on column public.voice_cards.audio_path is
  'Object path inside the voice-cards storage bucket: cards/{id}.wav.';
comment on column public.voice_cards.pattern is
  'The woven pattern made from the recording, as defined in docs/contract.md section 2.5.';

create index voice_cards_created_at_idx on public.voice_cards (created_at desc);
create index voice_cards_uploading_idx on public.voice_cards (created_at)
  where status = 'uploading';

-- The time each card was made, kept for a day, so that deleting cards does
-- not make room under the daily cap below. It holds nothing else about a
-- card. The cap check writes it; the web app's server only counts it.
create table public.voice_card_creations (
  created_at timestamptz not null default now()
);

comment on table public.voice_card_creations is
  'When each Voice card was made, kept for a day for the cap on new cards a day. Nothing else about the card.';

create index voice_card_creations_created_at_idx on public.voice_card_creations (created_at);

alter table public.voice_card_creations enable row level security;
revoke all on table public.voice_card_creations from anon, authenticated;
grant select, insert, delete on table public.voice_card_creations to service_role;

-- At most 200 new cards a day and 400 cards in all. The check runs here,
-- in the insert, so cards that arrive together cannot pass the caps
-- between them: each insert takes the lock and waits for the one before it
-- to finish, then counts with every card stored so far in view. The daily
-- cap counts the times in voice_card_creations, so a deleted card still
-- counts for its day; the cap in all counts the cards there are. The
-- numbers are MAX_CARDS_PER_DAY and MAX_CARDS_STORED in
-- apps/web/lib/voicecard/limits.ts, and a web app test checks that they
-- agree. The error code PT429 makes the Data API answer 429.
create function public.voice_cards_within_limits()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  max_per_day constant integer := 200;
  max_stored constant integer := 400;
begin
  perform pg_advisory_xact_lock(hashtextextended('public.voice_cards insert', 0));
  delete from public.voice_card_creations where created_at < now() - interval '1 day';
  if (select count(*) from public.voice_card_creations) >= max_per_day
    or (select count(*) from public.voice_cards) >= max_stored then
    raise exception using
      errcode = 'PT429',
      message = 'voice_cards_full',
      detail = format(
        'Rawi keeps at most %s new Voice cards a day and %s in all.', max_per_day, max_stored
      );
  end if;
  insert into public.voice_card_creations default values;
  return new;
end
$$;

revoke all on function public.voice_cards_within_limits() from public, anon, authenticated;

create trigger voice_cards_within_limits
  before insert on public.voice_cards
  for each row execute function public.voice_cards_within_limits();

-- Row level security is on with no policies, and the public roles lose the
-- table grants Supabase gives them by default. The web app reaches this
-- table from server code only, with the secret key.
alter table public.voice_cards enable row level security;
revoke all on table public.voice_cards from anon, authenticated;
grant select, insert, update, delete on table public.voice_cards to service_role;

-- Private bucket for card audio: one WAV per card, at most 2 MiB, which
-- holds 60 seconds of 16 kHz mono 16 bit audio. Browsers upload through
-- signed upload URLs and play through short lived signed URLs, both made by
-- the web app on the server, so the bucket needs no policies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voice-cards', 'voice-cards', false, 2097152, array['audio/wav'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
