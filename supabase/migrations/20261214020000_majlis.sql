-- Majlis: one microphone, every phone.
--
-- A host starts a room and gets a 6 digit code. Visitors join with the code,
-- pick a reading language and read along on their own phones. The host's
-- page sends each finished caption line to the web app's server. The server
-- translates the line once into the languages in use, stores it here and
-- broadcasts it on the room's private Realtime topic.
--
-- Only the web app's server reads or writes these tables. It uses the secret
-- key (role service_role). The publishable key reaches no table and no
-- function here. Its one right is to receive broadcasts on a room topic,
-- which only the server sends and which a phone learns only by joining.
--
-- Room text is deleted 24 hours after the room starts unless the host saves
-- it. apps/web/lib/majlis/README.md describes the flow, the limits and the
-- API.

-- One room.
create table public.majlis_rooms (
  id uuid primary key default gen_random_uuid(),
  -- The 6 digit code visitors type. Freed 24 hours after the start, also for
  -- a saved room, so codes can be used again.
  code text unique check (code ~ '^[0-9]{6}$'),
  -- The private Realtime topic. Random, so it cannot be guessed.
  topic text not null unique check (topic ~ '^majlis-[A-Za-z0-9_-]{22,64}$'),
  -- SHA-256 of the host's token, in hex. The token itself is never stored.
  host_token_hash text not null check (host_token_hash ~ '^[0-9a-f]{64}$'),
  title text check (title is null or length(trim(title)) between 1 and 80),
  status text not null default 'open' check (status in ('open', 'ended')),
  -- Languages every line is translated into even when no phone reads them,
  -- such as English for the stage.
  stage_langs text[] not null default '{}',
  created_at timestamptz not null default now(),
  code_expires_at timestamptz not null default now() + interval '24 hours',
  -- When the room and its text are deleted. Null once the host saves it.
  expires_at timestamptz default now() + interval '24 hours',
  ended_at timestamptz,
  saved_at timestamptz,
  last_line_at timestamptz,
  line_count integer not null default 0 check (line_count >= 0),
  question_count integer not null default 0 check (question_count >= 0),
  -- Translation spending of this room in millionths of a US dollar,
  -- reserved and settled, and the most it may reach.
  cap_micro_usd bigint not null check (cap_micro_usd >= 0),
  spent_micro_usd bigint not null default 0 check (spent_micro_usd >= 0),
  -- Languages whose earlier lines are being translated for a phone that
  -- joined late, by language code, with the time that work started.
  backfill_claims jsonb not null default '{}'::jsonb
    check (jsonb_typeof(backfill_claims) = 'object'),
  check ((saved_at is null) = (expires_at is not null))
);

comment on table public.majlis_rooms is
  'A Majlis room: one host, many phones reading along. See apps/web/lib/majlis/README.md.';
comment on column public.majlis_rooms.code is
  'The 6 digit join code, null once freed 24 hours after the start.';
comment on column public.majlis_rooms.topic is
  'Private Realtime topic of the room. Only the server broadcasts on it.';
comment on column public.majlis_rooms.host_token_hash is
  'SHA-256 of the host token in hex. The token is never stored.';
comment on column public.majlis_rooms.expires_at is
  'When the room and its text are deleted. Null when the host saved it.';
comment on column public.majlis_rooms.cap_micro_usd is
  'The most this room may spend on translation, in millionths of a US dollar.';

create index majlis_rooms_expires_at_idx on public.majlis_rooms (expires_at)
  where expires_at is not null;
create index majlis_rooms_code_expires_at_idx on public.majlis_rooms (code_expires_at)
  where code is not null;

-- One finished caption line of a room.
create table public.majlis_lines (
  room_id uuid not null references public.majlis_rooms (id) on delete cascade,
  -- Position of the line in the room, set by the host's page, from 0.
  seq integer not null check (seq >= 0 and seq < 100000),
  text_ar text not null check (length(trim(text_ar)) > 0 and length(text_ar) <= 1000),
  -- Object from language code to the translated line, such as {"en": "..."}.
  translations jsonb not null default '{}'::jsonb
    check (jsonb_typeof(translations) = 'object'),
  -- Glossary term ids found in the Arabic line.
  terms text[] not null default '{}',
  -- mic: spoken live. clip: from a recorded clip the host played.
  source text not null check (source in ('mic', 'clip')),
  start_s double precision check (start_s is null or start_s >= 0),
  end_s double precision check (end_s is null or end_s >= 0),
  created_at timestamptz not null default now(),
  primary key (room_id, seq)
);

comment on table public.majlis_lines is
  'Finished caption lines of a Majlis room with their translations.';

-- One phone reading a room. reader_id is a random id the phone keeps, not
-- a person.
create table public.majlis_readers (
  room_id uuid not null references public.majlis_rooms (id) on delete cascade,
  reader_id uuid not null,
  lang text not null check (lang ~ '^[a-z]{2,3}$'),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  questions_sent integer not null default 0 check (questions_sent >= 0),
  primary key (room_id, reader_id)
);

comment on table public.majlis_readers is
  'Phones reading a Majlis room, by a random id. Deleted 24 hours after the room starts.';

create index majlis_readers_room_seen_idx
  on public.majlis_readers (room_id, last_seen_at desc);

-- A visitor's question. It reaches the stage only after the host approves it.
create table public.majlis_questions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.majlis_rooms (id) on delete cascade,
  reader_id uuid not null,
  lang text not null check (lang ~ '^[a-z]{2,3}$'),
  text_original text not null
    check (length(trim(text_original)) > 0 and length(text_original) <= 200),
  -- The question in simple standard Arabic, null when it could not be
  -- translated.
  text_ar text check (text_ar is null or length(text_ar) <= 1000),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

comment on table public.majlis_questions is
  'Visitor questions. Shown on the stage in standard Arabic after the host approves.';

create index majlis_questions_room_idx
  on public.majlis_questions (room_id, created_at);

-- Spending and room starts of all rooms together, per UTC day.
create table public.majlis_days (
  day date primary key,
  spent_micro_usd bigint not null default 0 check (spent_micro_usd >= 0),
  rooms_started integer not null default 0 check (rooms_started >= 0)
);

comment on table public.majlis_days is
  'Translation spending and room starts of all Majlis rooms per UTC day.';

-- Translations of clip lines, made ahead of playback, so playing the clip
-- does not wait for the translation service. Live lines are not kept here.
-- Each room keeps its own: a host cannot plant a translation that another
-- room would show. Rows without a room are shared by every room; only the
-- project's owner adds those, pinned, from the SQL editor. A row goes with
-- its room, or 24 hours after its last use unless pinned.
create table public.majlis_translation_cache (
  id bigint generated always as identity primary key,
  room_id uuid references public.majlis_rooms (id) on delete cascade,
  text_key text not null check (length(text_key) between 1 and 1000),
  lang text not null check (lang ~ '^[a-z]{2,3}$'),
  text_out text not null check (length(text_out) <= 3000),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  used_at timestamptz not null default now(),
  unique nulls not distinct (room_id, text_key, lang),
  check (room_id is not null or pinned)
);

comment on table public.majlis_translation_cache is
  'Translations of clip lines, per Majlis room, or shared when pinned without a room. Deleted with the room or 24 hours after last use unless pinned.';

-- The translations a room may use: its own and the shared pinned ones,
-- a shared one first where both exist.
create function public.majlis_cache_rows(
  p_room_id uuid,
  p_text_keys text[],
  p_langs text[]
)
returns table (id bigint, text_key text, lang text, text_out text)
language sql
stable
set search_path = ''
as $$
  select distinct on (c.text_key, c.lang) c.id, c.text_key, c.lang, c.text_out
  from public.majlis_translation_cache c
  where (c.room_id = p_room_id or c.room_id is null)
    and c.text_key = any (p_text_keys)
    and c.lang = any (p_langs)
  order by c.text_key, c.lang, c.room_id nulls first;
$$;

-- Row level security on, no policies: the publishable key reads nothing.
alter table public.majlis_rooms enable row level security;
alter table public.majlis_lines enable row level security;
alter table public.majlis_readers enable row level security;
alter table public.majlis_questions enable row level security;
alter table public.majlis_days enable row level security;
alter table public.majlis_translation_cache enable row level security;

-- Helpers. Every function runs with the caller's rights (security invoker),
-- and only service_role may call them (grants at the end of this file).

-- A line as the web app sends it to phones.
create function public.majlis_line_json(p_line public.majlis_lines)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'seq', p_line.seq,
    'ar', p_line.text_ar,
    'tr', p_line.translations,
    'terms', to_jsonb(p_line.terms),
    'src', p_line.source,
    'start', p_line.start_s,
    'end', p_line.end_s
  );
$$;

-- Phones seen in the last p_window_s seconds.
create function public.majlis_phone_count(p_room_id uuid, p_window_s integer)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer
  from public.majlis_readers r
  where r.room_id = p_room_id
    and r.last_seen_at > now() - make_interval(secs => p_window_s);
$$;

-- Realtime messages that one broadcast from every busy room costs the whole
-- project: each phone seen in the last p_window_s seconds in any open room,
-- plus 2 for each open room that sent a line in that time or is sending now
-- (its big screen and the broadcast itself). The free plan's limit counts
-- for the whole project, so every room paces by this number.
create function public.majlis_project_load(p_room_id uuid, p_window_s integer)
returns integer
language sql
stable
set search_path = ''
as $$
  select (
    (
      select count(*)
      from public.majlis_readers r
      join public.majlis_rooms m on m.id = r.room_id
      where m.status = 'open'
        and (m.expires_at is null or m.expires_at > now())
        and r.last_seen_at > now() - make_interval(secs => p_window_s)
    )
    + 2 * (
      select count(*)
      from public.majlis_rooms m
      where m.status = 'open'
        and (m.expires_at is null or m.expires_at > now())
        and (m.id = p_room_id or m.last_line_at > now() - make_interval(secs => p_window_s))
    )
  )::integer;
$$;

-- Languages lines are translated into: those of phones seen in the last
-- p_window_s seconds, plus the room's stage languages. Arabic needs none.
create function public.majlis_langs_in_use(p_room_id uuid, p_window_s integer)
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(distinct l.lang order by l.lang), '{}')
  from (
    select r.lang
    from public.majlis_readers r
    where r.room_id = p_room_id
      and r.last_seen_at > now() - make_interval(secs => p_window_s)
    union
    select unnest(m.stage_langs)
    from public.majlis_rooms m
    where m.id = p_room_id
  ) as l (lang)
  where l.lang <> 'ar';
$$;

-- What any phone in the room may know about it.
create function public.majlis_room_json(p_room public.majlis_rooms, p_window_s integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_room.id,
    'code', p_room.code,
    'topic', p_room.topic,
    'title', p_room.title,
    'status', p_room.status,
    'created_at', p_room.created_at,
    'expires_at', p_room.expires_at,
    'saved', p_room.saved_at is not null,
    'line_count', p_room.line_count,
    'phones', public.majlis_phone_count(p_room.id, p_window_s),
    'langs', to_jsonb(public.majlis_langs_in_use(p_room.id, p_window_s))
  );
$$;

-- The last p_limit lines of a room, oldest first.
create function public.majlis_recent_lines(p_room_id uuid, p_limit integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(public.majlis_line_json(l) order by l.seq), '[]'::jsonb)
  from (
    select *
    from public.majlis_lines
    where room_id = p_room_id
    order by seq desc
    limit p_limit
  ) as l;
$$;

-- A live room by id, or no row when it is missing or expired.
create function public.majlis_live_room(p_room_id uuid)
returns setof public.majlis_rooms
language sql
stable
set search_path = ''
as $$
  select *
  from public.majlis_rooms
  where id = p_room_id
    and (expires_at is null or expires_at > now());
$$;

-- Budget. Reserves p_amount for one translation call against both the
-- room's cap and the cap of all rooms for the day. Returns false and
-- reserves nothing when either cap would be passed.
create function public.majlis_reserve(
  p_room_id uuid,
  p_amount bigint,
  p_day_cap bigint
)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
begin
  if p_amount <= 0 then
    return true;
  end if;
  update public.majlis_rooms
  set spent_micro_usd = spent_micro_usd + p_amount
  where id = p_room_id
    and spent_micro_usd + p_amount <= cap_micro_usd;
  if not found then
    return false;
  end if;
  insert into public.majlis_days (day) values (v_day) on conflict (day) do nothing;
  update public.majlis_days
  set spent_micro_usd = spent_micro_usd + p_amount
  where day = v_day
    and spent_micro_usd + p_amount <= p_day_cap;
  if not found then
    update public.majlis_rooms
    set spent_micro_usd = greatest(0, spent_micro_usd - p_amount)
    where id = p_room_id;
    return false;
  end if;
  return true;
end;
$$;

-- Replaces a reservation by what the call really cost.
create function public.majlis_settle(
  p_room_id uuid,
  p_reserved bigint,
  p_actual bigint
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_delta bigint := coalesce(p_actual, 0) - coalesce(p_reserved, 0);
  v_day date := (now() at time zone 'utc')::date;
begin
  if v_delta = 0 then
    return;
  end if;
  update public.majlis_rooms
  set spent_micro_usd = greatest(0, spent_micro_usd + v_delta)
  where id = p_room_id;
  insert into public.majlis_days (day) values (v_day) on conflict (day) do nothing;
  update public.majlis_days
  set spent_micro_usd = greatest(0, spent_micro_usd + v_delta)
  where day = v_day;
end;
$$;

-- Deletes what has expired. Runs every hour (see the end of this file) and
-- before a room is created.
create function public.majlis_purge()
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_rooms integer;
  v_codes integer;
  v_readers integer;
  v_questions integer;
  v_cache integer;
begin
  delete from public.majlis_rooms
  where expires_at is not null and expires_at <= now();
  get diagnostics v_rooms = row_count;

  update public.majlis_rooms
  set code = null
  where code is not null and code_expires_at <= now();
  get diagnostics v_codes = row_count;

  -- A saved room keeps its lines and approved questions, not its readers.
  delete from public.majlis_readers r
  using public.majlis_rooms m
  where r.room_id = m.id
    and m.created_at <= now() - interval '24 hours';
  get diagnostics v_readers = row_count;

  delete from public.majlis_questions q
  using public.majlis_rooms m
  where q.room_id = m.id
    and q.status <> 'approved'
    and m.created_at <= now() - interval '24 hours';
  get diagnostics v_questions = row_count;

  delete from public.majlis_translation_cache
  where not pinned and used_at <= now() - interval '24 hours';
  get diagnostics v_cache = row_count;

  delete from public.majlis_days
  where day < (now() at time zone 'utc')::date - 62;

  return jsonb_build_object(
    'rooms', v_rooms,
    'codes', v_codes,
    'readers', v_readers,
    'questions', v_questions,
    'cache', v_cache
  );
end;
$$;

-- Creates a room with the first free code of p_codes.
create function public.majlis_create_room(
  p_codes text[],
  p_topic text,
  p_host_hash text,
  p_title text,
  p_stage_langs text[],
  p_cap_micro_usd bigint,
  p_max_rooms_per_day integer
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_code text;
  v_room public.majlis_rooms;
begin
  perform public.majlis_purge();

  insert into public.majlis_days (day) values (v_day) on conflict (day) do nothing;
  update public.majlis_days
  set rooms_started = rooms_started + 1
  where day = v_day and rooms_started < p_max_rooms_per_day;
  if not found then
    return jsonb_build_object('error', 'too_many_rooms');
  end if;

  foreach v_code in array p_codes loop
    begin
      insert into public.majlis_rooms (
        code, topic, host_token_hash, title, stage_langs, cap_micro_usd
      )
      values (
        v_code,
        p_topic,
        p_host_hash,
        nullif(trim(coalesce(p_title, '')), ''),
        coalesce(p_stage_langs, '{}'),
        p_cap_micro_usd
      )
      returning * into v_room;
      return jsonb_build_object('room', public.majlis_room_json(v_room, 150));
    exception
      when unique_violation then
        -- The code belongs to another live room. Try the next one.
        null;
    end;
  end loop;

  return jsonb_build_object('error', 'no_free_code');
end;
$$;

-- A phone joins by code, or rejoins, and gets the room and its last lines.
create function public.majlis_join(
  p_code text,
  p_reader_id uuid,
  p_lang text,
  p_backfill integer,
  p_window_s integer,
  p_max_readers integer
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_room public.majlis_rooms;
begin
  select * into v_room
  from public.majlis_rooms
  where code = p_code
    and code_expires_at > now()
    and (expires_at is null or expires_at > now());
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;

  if not exists (
    select 1 from public.majlis_readers
    where room_id = v_room.id and reader_id = p_reader_id
  ) and (
    select count(*) from public.majlis_readers where room_id = v_room.id
  ) >= p_max_readers then
    return jsonb_build_object('error', 'room_full');
  end if;

  insert into public.majlis_readers (room_id, reader_id, lang)
  values (v_room.id, p_reader_id, p_lang)
  on conflict (room_id, reader_id)
  do update set lang = excluded.lang, last_seen_at = now();

  return jsonb_build_object(
    'room', public.majlis_room_json(v_room, p_window_s),
    'lines', public.majlis_recent_lines(v_room.id, p_backfill)
  );
end;
$$;

-- A phone that already joined says it is still reading, or changes its
-- language.
create function public.majlis_touch_reader(
  p_room_id uuid,
  p_reader_id uuid,
  p_lang text,
  p_window_s integer
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_room public.majlis_rooms;
begin
  select * into v_room from public.majlis_live_room(p_room_id);
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  update public.majlis_readers
  set lang = p_lang, last_seen_at = now()
  where room_id = p_room_id and reader_id = p_reader_id;
  if not found then
    return jsonb_build_object('error', 'not_joined');
  end if;
  return jsonb_build_object('room', public.majlis_room_json(v_room, p_window_s));
end;
$$;

-- What a phone or the stage may read about a room, without joining.
create function public.majlis_room_public(p_room_id uuid, p_window_s integer)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_room public.majlis_rooms;
begin
  select * into v_room from public.majlis_live_room(p_room_id);
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object(
    'room', public.majlis_room_json(v_room, p_window_s),
    'questions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', q.id,
        'lang', q.lang,
        'text', q.text_original,
        'ar', q.text_ar,
        'decided_at', q.decided_at
      ) order by q.decided_at), '[]'::jsonb)
      from public.majlis_questions q
      where q.room_id = p_room_id and q.status = 'approved'
    )
  );
end;
$$;

-- Lines after p_after, for phones whose Realtime connection dropped and for
-- late joiners that page back.
create function public.majlis_lines_after(
  p_room_id uuid,
  p_after integer,
  p_limit integer,
  p_window_s integer
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_room public.majlis_rooms;
begin
  select * into v_room from public.majlis_live_room(p_room_id);
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  return jsonb_build_object(
    'room', jsonb_build_object(
      'status', v_room.status,
      'line_count', v_room.line_count,
      'phones', public.majlis_phone_count(v_room.id, p_window_s)
    ),
    'lines', (
      select coalesce(jsonb_agg(public.majlis_line_json(l) order by l.seq), '[]'::jsonb)
      from (
        select *
        from public.majlis_lines
        where room_id = p_room_id and seq > p_after
        order by seq
        limit p_limit
      ) as l
    )
  );
end;
$$;

-- First half of sending lines. Checks the host, the room and the pace,
-- returns lines that already exist (a retry), the languages in use, cached
-- translations, and reserves the translation budget when a call is needed.
create function public.majlis_begin_lines(
  p_room_id uuid,
  p_host_hash text,
  p_seqs integer[],
  p_text_keys text[],
  p_reserve bigint,
  p_day_cap bigint,
  p_max_lines integer,
  p_window_s integer,
  p_min_gap_ms integer,
  p_msgs_per_s integer
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_room public.majlis_rooms;
  v_existing jsonb;
  v_langs text[];
  v_phones integer;
  v_gap_ms integer;
  v_cached jsonb;
  v_missing boolean;
  v_reserved bigint := 0;
begin
  select * into v_room
  from public.majlis_rooms
  where id = p_room_id and (expires_at is null or expires_at > now())
  for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_room.host_token_hash <> p_host_hash then
    return jsonb_build_object('error', 'forbidden');
  end if;

  select coalesce(jsonb_agg(public.majlis_line_json(l) order by l.seq), '[]'::jsonb)
  into v_existing
  from public.majlis_lines l
  where l.room_id = p_room_id and l.seq = any (p_seqs);
  if jsonb_array_length(v_existing) = cardinality(p_seqs) then
    return jsonb_build_object('topic', v_room.topic, 'existing', v_existing,
      'langs', '[]'::jsonb, 'cached', '{}'::jsonb, 'reserved', 0,
      'phones', public.majlis_phone_count(p_room_id, p_window_s));
  end if;

  if v_room.status <> 'open' then
    return jsonb_build_object('error', 'ended');
  end if;
  if v_room.line_count + cardinality(p_seqs) > p_max_lines then
    return jsonb_build_object('error', 'line_limit');
  end if;

  -- Every broadcast reaches every phone in its room, and the free plan
  -- allows about 100 messages a second for the whole project. So the gap
  -- grows with the phones of every open room and the rooms that are
  -- sending: together they stay under p_msgs_per_s, however many rooms
  -- there are and however full.
  v_phones := public.majlis_phone_count(p_room_id, p_window_s);
  v_gap_ms := greatest(
    p_min_gap_ms,
    (public.majlis_project_load(p_room_id, p_window_s) * 1000) / greatest(p_msgs_per_s, 1)
  );
  if v_room.last_line_at is not null
     and v_room.last_line_at > now() - make_interval(secs => v_gap_ms / 1000.0) then
    return jsonb_build_object(
      'error', 'too_soon',
      'retry_after_ms', greatest(1, ceil(extract(epoch from (
        v_room.last_line_at + make_interval(secs => v_gap_ms / 1000.0) - now()
      )) * 1000)::integer),
      'gap_ms', v_gap_ms
    );
  end if;

  v_langs := public.majlis_langs_in_use(p_room_id, p_window_s);

  select coalesce(jsonb_object_agg(k.text_key, k.by_lang), '{}'::jsonb)
  into v_cached
  from (
    select c.text_key, jsonb_object_agg(c.lang, c.text_out) as by_lang
    from public.majlis_cache_rows(p_room_id, p_text_keys, v_langs) c
    group by c.text_key
  ) as k;

  select exists (
    select 1
    from unnest(p_text_keys) as t (text_key)
    cross join unnest(v_langs) as g (lang)
    where not coalesce((v_cached -> t.text_key) ? g.lang, false)
  ) into v_missing;

  if v_missing and p_reserve > 0
     and public.majlis_reserve(p_room_id, p_reserve, p_day_cap) then
    v_reserved := p_reserve;
  end if;

  -- Mark the send now, so two quick requests cannot both pass the pace check.
  update public.majlis_rooms set last_line_at = now() where id = p_room_id;

  return jsonb_build_object(
    'topic', v_room.topic,
    'existing', v_existing,
    'langs', to_jsonb(v_langs),
    'cached', v_cached,
    'missing', v_missing,
    'reserved', v_reserved,
    'phones', v_phones,
    'gap_ms', v_gap_ms
  );
end;
$$;

-- Second half of sending lines: stores them, settles the budget and keeps
-- fresh clip translations in the cache. Returns the stored lines. The lines
-- are broadcast right after this, so it also marks the room's last line:
-- the pace then counts from the delivery, not only from when the send
-- began, and a slow translation cannot put two broadcasts back to back.
create function public.majlis_commit_lines(
  p_room_id uuid,
  p_lines jsonb,
  p_fresh jsonb,
  p_reserved bigint,
  p_actual bigint
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_inserted integer;
begin
  with incoming as (
    select *
    from jsonb_to_recordset(p_lines) as i (
      seq integer,
      ar text,
      tr jsonb,
      terms text[],
      src text,
      start_s double precision,
      end_s double precision
    )
  )
  insert into public.majlis_lines (
    room_id, seq, text_ar, translations, terms, source, start_s, end_s
  )
  select p_room_id, i.seq, i.ar, coalesce(i.tr, '{}'::jsonb), coalesce(i.terms, '{}'),
    i.src, i.start_s, i.end_s
  from incoming i
  on conflict (room_id, seq) do nothing;
  get diagnostics v_inserted = row_count;

  update public.majlis_rooms
  set line_count = line_count + v_inserted,
    last_line_at = greatest(last_line_at, now())
  where id = p_room_id;

  perform public.majlis_settle(p_room_id, p_reserved, p_actual);

  insert into public.majlis_translation_cache (room_id, text_key, lang, text_out)
  select p_room_id, f.text_key, f.lang, f.text_out
  from jsonb_to_recordset(coalesce(p_fresh, '[]'::jsonb))
    as f (text_key text, lang text, text_out text)
  on conflict (room_id, text_key, lang)
  do update set text_out = excluded.text_out, used_at = now();

  return jsonb_build_object(
    'inserted', v_inserted,
    'lines', (
      select coalesce(jsonb_agg(public.majlis_line_json(l) order by l.seq), '[]'::jsonb)
      from public.majlis_lines l
      where l.room_id = p_room_id
        and l.seq in (select (e ->> 'seq')::integer from jsonb_array_elements(p_lines) as e)
    )
  );
end;
$$;

-- A phone that reads a language no phone read before also gets the earlier
-- lines in it. Returns up to p_limit of the latest lines that lack the
-- language and claims that work for p_claim_s seconds, so phones that join
-- together do not pay for the same translation twice. Returns busy while
-- another request holds the claim. The claim's time comes back as
-- claimed_at, and majlis_add_translations ends the claim only while it is
-- still that one.
create function public.majlis_begin_backfill(
  p_room_id uuid,
  p_reader_id uuid,
  p_lang text,
  p_limit integer,
  p_claim_s integer
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_room public.majlis_rooms;
  v_todo jsonb;
  v_claimed_at timestamptz;
  v_now timestamptz := now();
begin
  select * into v_room
  from public.majlis_rooms
  where id = p_room_id and (expires_at is null or expires_at > now())
  for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if not exists (
    select 1 from public.majlis_readers
    where room_id = p_room_id and reader_id = p_reader_id
  ) then
    return jsonb_build_object('error', 'not_joined');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('seq', l.seq, 'ar', l.text_ar)
    order by l.seq), '[]'::jsonb)
  into v_todo
  from (
    select seq, text_ar
    from public.majlis_lines
    where room_id = p_room_id and not (translations ? p_lang)
    order by seq desc
    limit p_limit
  ) as l;
  if jsonb_array_length(v_todo) = 0 then
    return jsonb_build_object('todo', v_todo);
  end if;

  v_claimed_at := (v_room.backfill_claims ->> p_lang)::timestamptz;
  if v_claimed_at is not null
     and v_claimed_at > now() - make_interval(secs => p_claim_s) then
    return jsonb_build_object(
      'busy', true,
      'retry_after_ms', greatest(1, ceil(extract(epoch from (
        v_claimed_at + make_interval(secs => p_claim_s) - now()
      )) * 1000)::integer)
    );
  end if;

  update public.majlis_rooms
  set backfill_claims = backfill_claims || jsonb_build_object(p_lang, v_now)
  where id = p_room_id;
  return jsonb_build_object('todo', v_todo, 'claimed_at', v_now);
end;
$$;

-- Adds one language to lines that lack it, ends the claim of
-- majlis_begin_backfill and settles the reservation made for the call.
-- Returns the changed lines.
create function public.majlis_add_translations(
  p_room_id uuid,
  p_lang text,
  p_items jsonb,
  p_reserved bigint,
  p_actual bigint,
  p_claimed_at timestamptz
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_updated integer;
begin
  update public.majlis_lines l
  set translations = l.translations || jsonb_build_object(p_lang, i.text_out)
  from jsonb_to_recordset(p_items) as i (seq integer, text_out text)
  where l.room_id = p_room_id
    and l.seq = i.seq
    and not (l.translations ? p_lang);
  get diagnostics v_updated = row_count;

  -- Ends this request's claim only. A claim that ran out while the request
  -- still worked, and that another request took since, stays with that one.
  update public.majlis_rooms
  set backfill_claims = backfill_claims - p_lang
  where id = p_room_id
    and (backfill_claims ->> p_lang)::timestamptz = p_claimed_at;

  perform public.majlis_settle(p_room_id, p_reserved, p_actual);

  return jsonb_build_object(
    'updated', v_updated,
    'lines', (
      select coalesce(jsonb_agg(public.majlis_line_json(l) order by l.seq), '[]'::jsonb)
      from public.majlis_lines l
      where l.room_id = p_room_id
        and l.seq in (select (e ->> 'seq')::integer from jsonb_array_elements(p_items) as e)
    )
  );
end;
$$;

-- Cached clip translations of a room for a list of lines. The host's page
-- asks for them just before playing a clip, so each one found is kept for
-- another 24 hours: the hourly purge cannot remove them during the playback.
create function public.majlis_cache_get(
  p_room_id uuid,
  p_text_keys text[],
  p_langs text[]
)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  with found as (
    update public.majlis_translation_cache c
    set used_at = now()
    from public.majlis_cache_rows(p_room_id, p_text_keys, p_langs) r
    where c.id = r.id
    returning c.text_key, c.lang, c.text_out
  )
  select coalesce(jsonb_object_agg(k.text_key, k.by_lang), '{}'::jsonb)
  from (
    select f.text_key, jsonb_object_agg(f.lang, f.text_out) as by_lang
    from found f
    group by f.text_key
  ) as k;
$$;

-- Stores clip translations made ahead of playback, and settles their call.
create function public.majlis_cache_put(
  p_room_id uuid,
  p_items jsonb,
  p_reserved bigint,
  p_actual bigint
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_stored integer;
begin
  insert into public.majlis_translation_cache (room_id, text_key, lang, text_out)
  select p_room_id, f.text_key, f.lang, f.text_out
  from jsonb_to_recordset(p_items)
    as f (text_key text, lang text, text_out text)
  on conflict (room_id, text_key, lang)
  do update set text_out = excluded.text_out, used_at = now();
  get diagnostics v_stored = row_count;
  perform public.majlis_settle(p_room_id, p_reserved, p_actual);
  return v_stored;
end;
$$;

-- What the host's page needs: the room, spending and questions.
create function public.majlis_host_view(
  p_room_id uuid,
  p_host_hash text,
  p_window_s integer
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_room public.majlis_rooms;
begin
  select * into v_room from public.majlis_live_room(p_room_id);
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_room.host_token_hash <> p_host_hash then
    return jsonb_build_object('error', 'forbidden');
  end if;
  return jsonb_build_object(
    'room', public.majlis_room_json(v_room, p_window_s) || jsonb_build_object(
      'code_expires_at', v_room.code_expires_at,
      'cap_micro_usd', v_room.cap_micro_usd,
      'spent_micro_usd', v_room.spent_micro_usd,
      'question_count', v_room.question_count
    ),
    'questions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', q.id,
        'lang', q.lang,
        'text', q.text_original,
        'ar', q.text_ar,
        'status', q.status,
        'created_at', q.created_at
      ) order by q.created_at), '[]'::jsonb)
      from public.majlis_questions q
      where q.room_id = p_room_id
    )
  );
end;
$$;

-- The host ends, reopens, saves, unsaves or deletes the room.
create function public.majlis_host_action(
  p_room_id uuid,
  p_host_hash text,
  p_action text
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_room public.majlis_rooms;
begin
  select * into v_room
  from public.majlis_rooms
  where id = p_room_id and (expires_at is null or expires_at > now())
  for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_room.host_token_hash <> p_host_hash then
    return jsonb_build_object('error', 'forbidden');
  end if;

  if p_action = 'end' then
    update public.majlis_rooms
    set status = 'ended', ended_at = coalesce(ended_at, now())
    where id = p_room_id
    returning * into v_room;
  elsif p_action = 'reopen' then
    update public.majlis_rooms
    set status = 'open', ended_at = null
    where id = p_room_id
    returning * into v_room;
  elsif p_action = 'save' then
    update public.majlis_rooms
    set saved_at = coalesce(saved_at, now()), expires_at = null
    where id = p_room_id
    returning * into v_room;
  elsif p_action = 'unsave' then
    update public.majlis_rooms
    set saved_at = null,
      expires_at = greatest(created_at + interval '24 hours', now() + interval '1 hour')
    where id = p_room_id
    returning * into v_room;
  elsif p_action = 'delete' then
    delete from public.majlis_rooms where id = p_room_id;
    return jsonb_build_object('deleted', true, 'topic', v_room.topic);
  else
    return jsonb_build_object('error', 'invalid_action');
  end if;

  return jsonb_build_object('room', public.majlis_room_json(v_room, 150));
end;
$$;

-- First half of a visitor's question: checks the limits and reserves the
-- budget for translating it into Arabic.
create function public.majlis_begin_question(
  p_room_id uuid,
  p_reader_id uuid,
  p_max_per_reader integer,
  p_max_per_room integer,
  p_reserve bigint,
  p_day_cap bigint
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_room public.majlis_rooms;
  v_reserved bigint := 0;
begin
  select * into v_room
  from public.majlis_rooms
  where id = p_room_id and (expires_at is null or expires_at > now())
  for update;
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_room.status <> 'open' then
    return jsonb_build_object('error', 'ended');
  end if;
  if v_room.question_count >= p_max_per_room then
    return jsonb_build_object('error', 'room_limit');
  end if;

  update public.majlis_readers
  set questions_sent = questions_sent + 1, last_seen_at = now()
  where room_id = p_room_id
    and reader_id = p_reader_id
    and questions_sent < p_max_per_reader;
  if not found then
    if exists (
      select 1 from public.majlis_readers
      where room_id = p_room_id and reader_id = p_reader_id
    ) then
      return jsonb_build_object('error', 'reader_limit');
    end if;
    return jsonb_build_object('error', 'not_joined');
  end if;

  update public.majlis_rooms
  set question_count = question_count + 1
  where id = p_room_id;

  if p_reserve > 0 and public.majlis_reserve(p_room_id, p_reserve, p_day_cap) then
    v_reserved := p_reserve;
  end if;
  return jsonb_build_object('reserved', v_reserved);
end;
$$;

-- Second half: stores the question for the host, settles the budget.
create function public.majlis_commit_question(
  p_room_id uuid,
  p_reader_id uuid,
  p_lang text,
  p_text text,
  p_text_ar text,
  p_reserved bigint,
  p_actual bigint
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_question public.majlis_questions;
begin
  insert into public.majlis_questions (room_id, reader_id, lang, text_original, text_ar)
  values (p_room_id, p_reader_id, p_lang, p_text, nullif(trim(coalesce(p_text_ar, '')), ''))
  returning * into v_question;
  perform public.majlis_settle(p_room_id, p_reserved, p_actual);
  return jsonb_build_object(
    'id', v_question.id,
    'status', v_question.status,
    'ar', v_question.text_ar
  );
end;
$$;

-- The host approves or rejects a question.
create function public.majlis_decide_question(
  p_room_id uuid,
  p_host_hash text,
  p_question_id uuid,
  p_decision text
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_room public.majlis_rooms;
  v_question public.majlis_questions;
  v_changed boolean;
begin
  if p_decision not in ('approved', 'rejected') then
    return jsonb_build_object('error', 'invalid_decision');
  end if;
  select * into v_room from public.majlis_live_room(p_room_id);
  if not found then
    return jsonb_build_object('error', 'not_found');
  end if;
  if v_room.host_token_hash <> p_host_hash then
    return jsonb_build_object('error', 'forbidden');
  end if;

  update public.majlis_questions
  set status = p_decision, decided_at = now()
  where id = p_question_id and room_id = p_room_id and status = 'pending'
  returning * into v_question;
  v_changed := found;
  if not v_changed then
    select * into v_question
    from public.majlis_questions
    where id = p_question_id and room_id = p_room_id;
    if not found then
      return jsonb_build_object('error', 'question_not_found');
    end if;
  end if;
  return jsonb_build_object(
    'changed', v_changed,
    'topic', v_room.topic,
    'question', jsonb_build_object(
      'id', v_question.id,
      'lang', v_question.lang,
      'text', v_question.text_original,
      'ar', v_question.text_ar,
      'status', v_question.status,
      'decided_at', v_question.decided_at
    )
  );
end;
$$;

-- Only the server's role may run these functions and touch these tables.
-- Supabase grants new tables and functions in public to anon and
-- authenticated by default, so the grants are taken back here.
revoke all on table
  public.majlis_rooms,
  public.majlis_lines,
  public.majlis_readers,
  public.majlis_questions,
  public.majlis_days,
  public.majlis_translation_cache
from anon, authenticated, public;

grant select, insert, update, delete on table
  public.majlis_rooms,
  public.majlis_lines,
  public.majlis_readers,
  public.majlis_questions,
  public.majlis_days,
  public.majlis_translation_cache
to service_role;

do $$
declare
  v_function regprocedure;
begin
  for v_function in
    select p.oid::regprocedure
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'majlis\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_function);
    execute format('grant execute on function %s to service_role', v_function);
  end loop;
end;
$$;

-- Phones receive broadcasts on room topics. Joining a private channel needs
-- select on realtime.messages; there is no insert policy, so no phone can
-- send. The server sends with the secret key, which bypasses these policies.
create policy "majlis phones receive room broadcasts"
on realtime.messages
for select
to anon, authenticated
using (
  (select realtime.topic()) like 'majlis-%'
  and realtime.messages.extension = 'broadcast'
);

-- Hourly purge, where Supabase Cron (pg_cron) is available. Local test
-- databases without it skip this block.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    grant usage on schema cron to postgres;
    perform cron.schedule('majlis-purge', '7 * * * *', 'select public.majlis_purge()');
    perform cron.schedule(
      'majlis-cron-history',
      '37 3 * * *',
      $job$delete from cron.job_run_details where end_time < now() - interval '7 days'$job$
    );
  end if;
end;
$$;
