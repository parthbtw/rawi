-- Initial schema for Rawi. The tables and the bucket are defined in
-- docs/contract.md. Change them only through a PR that updates the contract.

-- A story: one captioned recording saved under the speaker's name.
create table public.stories (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  speaker_name text not null check (length(trim(speaker_name)) > 0),
  title text,
  source text not null check (source in ('listen', 'clip', 'stage')),
  audio_path text,
  duration double precision check (duration is null or duration >= 0),
  model_id text not null,
  segments jsonb not null default '[]'::jsonb
    check (jsonb_typeof(segments) = 'array')
);

comment on table public.stories is
  'A captioned recording saved under the speaker''s name.';
comment on column public.stories.source is
  'The screen that created the story: listen, clip or stage.';
comment on column public.stories.audio_path is
  'Object path inside the audio storage bucket, or null when no audio was kept.';
comment on column public.stories.duration is
  'Length of the recording in seconds.';
comment on column public.stories.model_id is
  'The model_id the speech service reported for this transcript.';
comment on column public.stories.segments is
  'Array of story segments as defined in docs/contract.md.';

create index stories_created_at_idx on public.stories (created_at desc);

-- One participant sitting the comprehension study.
create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  participant_label text not null check (length(trim(participant_label)) > 0),
  consent_given boolean not null check (consent_given),
  metadata jsonb not null default '{}'::jsonb
    check (jsonb_typeof(metadata) = 'object')
);

comment on table public.study_sessions is
  'One participant sitting the comprehension study.';
comment on column public.study_sessions.participant_label is
  'A nickname or code for the participant. It does not need to be a real name.';
comment on column public.study_sessions.consent_given is
  'Must be true. A session is only stored after the participant agrees.';
comment on column public.study_sessions.metadata is
  'Participant details the study asks for, such as Arabic level.';

-- One answer to one study question.
create table public.study_responses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  session_id uuid not null references public.study_sessions (id) on delete cascade,
  item_id text not null check (length(trim(item_id)) > 0),
  condition text not null check (length(trim(condition)) > 0),
  answer text not null,
  is_correct boolean,
  response_ms integer check (response_ms is null or response_ms >= 0),
  unique (session_id, item_id)
);

comment on table public.study_responses is
  'One answer to one study question.';
comment on column public.study_responses.item_id is
  'Identifier of the question in the study definition.';
comment on column public.study_responses.condition is
  'What the participant was shown for this question, for example baseline captions or Rawi captions.';
comment on column public.study_responses.is_correct is
  'Null until the answer has been marked.';
comment on column public.study_responses.response_ms is
  'Time taken to answer, in milliseconds.';

create index study_responses_session_id_idx on public.study_responses (session_id);

-- Row level security is on with no policies, so the public API keys cannot
-- read or write these tables. The web app reaches them from server code only,
-- using the secret key.
alter table public.stories enable row level security;
alter table public.study_sessions enable row level security;
alter table public.study_responses enable row level security;

-- Private bucket for story audio. Files are read through signed URLs that
-- the web app creates on the server.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'audio',
  'audio',
  false,
  52428800,
  array[
    'audio/wav',
    'audio/x-wav',
    'audio/webm',
    'audio/ogg',
    'audio/mpeg',
    'audio/mp4',
    'audio/flac'
  ]
)
on conflict (id) do nothing;
