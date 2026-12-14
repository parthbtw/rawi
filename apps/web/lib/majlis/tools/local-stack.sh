#!/usr/bin/env bash
# A local copy of the Supabase pieces Majlis uses, for tests only: Postgres
# (Supabase's image), PostgREST and Realtime, in Docker. It applies every
# supabase/migrations/*majlis*.sql file. Nothing here talks to the live
# project.
#
#   apps/web/lib/majlis/tools/local-stack.sh         start (or restart) it
#   apps/web/lib/majlis/tools/local-stack.sh stop    remove it
#
# Then run local-gateway.mjs, which serves the same addresses as a hosted
# project and prints the environment the web app needs.
#
# Every start makes a new random password and JWT secret, kept in
# $MAJLIS_LOCAL_DIR (default /tmp/rawi-majlis-local).
set -euo pipefail

NET=rawi-majlis-local
DB=rawi-majlis-db
REST=rawi-majlis-rest
# Realtime reads its tenant from the first label of the host name.
RT=realtime-dev.rawi-majlis-realtime
DB_PORT=${MAJLIS_LOCAL_DB_PORT:-54422}
REST_PORT=${MAJLIS_LOCAL_REST_PORT:-54430}
RT_PORT=${MAJLIS_LOCAL_REALTIME_PORT:-54440}
STATE=${MAJLIS_LOCAL_DIR:-/tmp/rawi-majlis-local}
ROOT=$(cd "$(dirname "$0")/../../../../.." && pwd)

docker rm -f "$DB" "$REST" "$RT" >/dev/null 2>&1 || true
if [ "${1:-}" = "stop" ]; then
  docker network rm "$NET" >/dev/null 2>&1 || true
  echo "stopped"
  exit 0
fi

mkdir -p "$STATE/init"
PW=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
cat > "$STATE/init/97-_supabase.sql" <<'SQL'
\set pguser `echo "$POSTGRES_USER"`
CREATE DATABASE _supabase WITH OWNER :pguser;
SQL
cat > "$STATE/init/99-realtime.sql" <<'SQL'
\set pguser `echo "$POSTGRES_USER"`
create schema if not exists _realtime;
alter schema _realtime owner to :pguser;
SQL
cat > "$STATE/init/99-roles.sql" <<'SQL'
\set pgpass `echo "$POSTGRES_PASSWORD"`
ALTER USER authenticator WITH PASSWORD :'pgpass';
ALTER USER pgbouncer WITH PASSWORD :'pgpass';
ALTER USER supabase_auth_admin WITH PASSWORD :'pgpass';
ALTER USER supabase_storage_admin WITH PASSWORD :'pgpass';
SQL

docker network inspect "$NET" >/dev/null 2>&1 || docker network create "$NET" >/dev/null
docker run -d --name "$DB" --network "$NET" -p "127.0.0.1:$DB_PORT:5432" \
  -e POSTGRES_PASSWORD="$PW" -e PGPASSWORD="$PW" -e POSTGRES_DB=postgres \
  -e POSTGRES_HOST=/var/run/postgresql -e PGPORT=5432 -e POSTGRES_PORT=5432 -e JWT_EXP=3600 \
  -v "$STATE/init/97-_supabase.sql:/docker-entrypoint-initdb.d/migrations/97-_supabase.sql:ro" \
  -v "$STATE/init/99-realtime.sql:/docker-entrypoint-initdb.d/migrations/99-realtime.sql:ro" \
  -v "$STATE/init/99-roles.sql:/docker-entrypoint-initdb.d/init-scripts/99-roles.sql:ro" \
  supabase/postgres:17.6.1.136 \
  postgres -c config_file=/etc/postgresql/postgresql.conf -c log_min_messages=fatal >/dev/null
for _ in $(seq 1 90); do
  docker exec "$DB" pg_isready -U postgres -h localhost >/dev/null 2>&1 && break
  sleep 1
done
sleep 3

docker run -d --name "$RT" --network "$NET" -p "127.0.0.1:$RT_PORT:4000" \
  -e PORT=4000 -e DB_HOST="$DB" -e DB_PORT=5432 -e DB_USER=supabase_admin -e DB_PASSWORD="$PW" \
  -e DB_NAME=postgres -e DB_AFTER_CONNECT_QUERY='SET search_path TO _realtime' \
  -e DB_ENC_KEY=supabaserealtime -e API_JWT_SECRET="$JWT_SECRET" \
  -e SECRET_KEY_BASE="$(openssl rand -hex 32)" -e METRICS_JWT_SECRET="$JWT_SECRET" \
  -e RELEASE_COOKIE="$(openssl rand -hex 28)" -e ERL_AFLAGS='-proto_dist inet_tcp' \
  -e GEN_RPC_SOCKET_IP=127.0.0.1 -e CLUSTER_STRATEGIES= -e RLIMIT_NOFILE=10000 \
  -e APP_NAME=realtime -e SEED_SELF_HOST=true -e RUN_JANITOR=true \
  -e DISABLE_HEALTHCHECK_LOGGING=true \
  public.ecr.aws/supabase/realtime:v2.177.1 >/dev/null

docker run -d --name "$REST" --network "$NET" -p "127.0.0.1:$REST_PORT:3000" \
  -e PGRST_DB_URI="postgres://authenticator:$PW@$DB:5432/postgres" \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon -e PGRST_DB_MAX_ROWS=1000 \
  -e PGRST_JWT_SECRET="$JWT_SECRET" \
  public.ecr.aws/supabase/postgrest:v14.18 >/dev/null

# Realtime creates realtime.messages when it first starts. The Majlis
# migration adds a policy to it, so wait for it.
for _ in $(seq 1 120); do
  ready=$(docker exec "$DB" psql -tA -U postgres -d postgres \
    -c "select to_regclass('realtime.messages') is not null" 2>/dev/null || true)
  [ "$ready" = "t" ] && break
  sleep 1
done

for file in "$ROOT"/supabase/migrations/*majlis*.sql; do
  docker exec -i "$DB" psql -v ON_ERROR_STOP=1 -q -U postgres -d postgres < "$file"
  echo "applied $(basename "$file")"
done
# PostgREST reads the new functions.
docker exec "$DB" psql -q -U postgres -d postgres -c "notify pgrst, 'reload schema'"

cat > "$STATE/env" <<ENV
MAJLIS_LOCAL_JWT_SECRET=$JWT_SECRET
MAJLIS_LOCAL_REST=http://127.0.0.1:$REST_PORT
MAJLIS_LOCAL_REALTIME=127.0.0.1:$RT_PORT
MAJLIS_LOCAL_DB_URL=postgres://postgres:$PW@127.0.0.1:$DB_PORT/postgres
ENV
chmod 600 "$STATE/env"
echo "started; settings in $STATE/env"
