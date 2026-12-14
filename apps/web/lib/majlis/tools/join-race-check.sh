#!/usr/bin/env bash
# Two phones join a room that has one place left, at the same moment. One
# must get in and the other must hear that the room is full. Runs against
# the database of the local stack (local-stack.sh), never the live project,
# and deletes its room at the end.
#
#   apps/web/lib/majlis/tools/join-race-check.sh
#
# MAJLIS_DB_CONTAINER names another database container.
set -euo pipefail

DB=${MAJLIS_DB_CONTAINER:-rawi-majlis-db}
psql_db() {
  docker exec -i "$DB" psql -U postgres -d postgres -X -q -t -A -v ON_ERROR_STOP=1 "$@"
}

# A room whose cap is 2 phones, with one phone in it already.
read -r ROOM CODE < <(psql_db <<'SQL'
with code as (
  select c::text as code
  from generate_series(900000, 999999) as c
  where c::text not in (select code from public.majlis_rooms where code is not null)
  order by random()
  limit 1
)
insert into public.majlis_rooms (code, topic, host_token_hash, cap_micro_usd)
select code,
       'majlis-' || replace(gen_random_uuid()::text, '-', ''),
       md5(random()::text) || md5(random()::text),
       0
from code
returning id || ' ' || code;
SQL
)
trap 'psql_db -c "delete from public.majlis_rooms where id = '"'$ROOM'"'" >/dev/null' EXIT
psql_db -c "select public.majlis_join('$CODE', gen_random_uuid(), 'en', 0, 150, 2)" >/dev/null

# Phone A joins and holds its transaction open for 2 seconds. Phone B joins
# half a second later, while A has joined but not yet committed.
A_OUT=$(mktemp)
psql_db > "$A_OUT" <<SQL &
begin;
select coalesce(public.majlis_join('$CODE', gen_random_uuid(), 'en', 0, 150, 2) ->> 'error', 'joined');
select pg_sleep(2);
commit;
SQL
A_PID=$!
sleep 0.5
B_START=$(date +%s%N)
B=$(psql_db -c "select coalesce(public.majlis_join('$CODE', gen_random_uuid(), 'en', 0, 150, 2) ->> 'error', 'joined')")
B_WAIT_MS=$(( ($(date +%s%N) - B_START) / 1000000 ))
wait "$A_PID"
A=$(grep -v '^$' "$A_OUT" | head -n 1)
rm -f "$A_OUT"
READERS=$(psql_db -c "select count(*) from public.majlis_readers where room_id = '$ROOM'")

echo "phone A: $A"
echo "phone B: $B (answered after ${B_WAIT_MS} ms)"
echo "phones in the room: $READERS (cap 2)"
if [ "$A" = "joined" ] && [ "$B" = "room_full" ] && [ "$READERS" = "2" ]; then
  echo "ok: the second phone waited for the first and found the room full"
else
  echo "FAILED: the room took more phones than its cap" >&2
  exit 1
fi
