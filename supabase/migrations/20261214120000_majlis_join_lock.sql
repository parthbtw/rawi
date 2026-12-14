-- Two phones joining a room that has one place left could both count the
-- readers before either was stored, so a room could pass its cap. A join
-- now locks its room's row first, so joins to one room take turns. The
-- lock is FOR NO KEY UPDATE: new lines and readers of the room can still
-- be stored while it is held, and only changes to the room's own row wait.
create or replace function public.majlis_join(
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
    and (expires_at is null or expires_at > now())
  for no key update;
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

-- Only the server's role may run it, as before.
revoke all on function public.majlis_join(text, uuid, text, integer, integer, integer)
from public, anon, authenticated;
grant execute on function public.majlis_join(text, uuid, text, integer, integer, integer)
to service_role;
