#!/bin/bash
set -euo pipefail
trap 'printf "Empty runtime probe failed at line %s\n" "$LINENO" >&2' ERR
test "$(id -u)" -ne 0
test ! -e /var/run/docker.sock
test ! -e /mnt/c
for interface in /sys/class/net/*; do
  test -d "$interface" || continue
  case "${interface##*/}" in
    lo) ;;
    sit0|tunl0) test "$(cat "$interface/operstate")" = 'down' ;;
    *) printf 'Unexpected network interface\n' >&2; exit 1 ;;
  esac
done
test "$(awk 'NR > 1 { count++ } END { print count+0 }' /proc/net/route)" = 0
test "$(awk '$NF != "lo" { count++ } END { print count+0 }' /proc/net/ipv6_route)" = 0
grep -Eq '^CapEff:[[:space:]]+0+$' /proc/self/status
grep -Eq '^NoNewPrivs:[[:space:]]+1$' /proc/self/status
grep -Eq '^Seccomp:[[:space:]]+2$' /proc/self/status
if timeout 3 bash -c 'exec 3<>/dev/tcp/1.1.1.1/443' >/dev/null 2>&1; then
  printf 'Unexpected external network access\n' >&2
  exit 1
fi
test "$(stat -f -c %T /tmp)" = 'tmpfs'
if ! initdb -D /tmp/c05-runtime-pg --username=postgres --auth=trust --no-sync >/tmp/c05-init.log 2>&1; then
  cat /tmp/c05-init.log >&2
  exit 1
fi
trap 'pg_ctl -D /tmp/c05-runtime-pg -m immediate -w stop >/dev/null 2>&1 || true' EXIT
if ! pg_ctl -D /tmp/c05-runtime-pg -l /tmp/c05-pg.log \
  -o "-c listen_addresses='' -c unix_socket_directories=/tmp -c shared_preload_libraries=pg_stat_statements,pg_cron,pg_net -c cron.database_name=postgres -c cron.launch_active_jobs=off -c max_connections=20" \
  -w start >/dev/null; then
  cat /tmp/c05-pg.log >&2
  exit 1
fi
psql -X -h /tmp -U postgres -d postgres -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
CREATE SCHEMA extensions;
CREATE EXTENSION pg_cron VERSION '1.6.4';
CREATE EXTENSION pg_net VERSION '0.20.4';
CREATE EXTENSION pg_stat_statements WITH SCHEMA extensions VERSION '1.11';
CREATE EXTENSION pgcrypto WITH SCHEMA extensions VERSION '1.3';
CREATE EXTENSION postgis WITH SCHEMA extensions VERSION '3.3.7';
CREATE EXTENSION supabase_vault VERSION '0.3.1';
CREATE EXTENSION "uuid-ossp" WITH SCHEMA extensions VERSION '1.1';
DO $$ BEGIN
  IF extensions.ST_AsText(extensions.ST_Point(1, 2)) <> 'POINT(1 2)' THEN
    RAISE EXCEPTION 'Spatial fixture failed';
  END IF;
  IF encode(extensions.digest('c05-fixture', 'sha256'), 'hex') IS NULL THEN
    RAISE EXCEPTION 'Crypto fixture failed';
  END IF;
  IF extensions.uuid_generate_v4() IS NULL THEN RAISE EXCEPTION 'UUID fixture failed'; END IF;
END $$;
CREATE SCHEMA c05_fixture;
CREATE ROLE c05_fixture_reader NOLOGIN;
CREATE TABLE c05_fixture.parent (id integer PRIMARY KEY);
CREATE TABLE c05_fixture.attachment (
  id integer PRIMARY KEY,
  parent_id integer REFERENCES c05_fixture.parent(id),
  label text NOT NULL CHECK (length(label) > 0),
  bytes bytea NOT NULL
);
INSERT INTO c05_fixture.parent VALUES (1), (2);
INSERT INTO c05_fixture.attachment VALUES
  (1, 1, 'synthetic visible attachment', decode('000102ff', 'hex')),
  (2, 2, 'synthetic hidden attachment', decode('fefdfc00', 'hex'));
ALTER TABLE c05_fixture.attachment ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_visibility ON c05_fixture.attachment FOR SELECT
  TO c05_fixture_reader USING (parent_id = 1);
GRANT USAGE ON SCHEMA c05_fixture TO c05_fixture_reader;
GRANT SELECT ON c05_fixture.attachment TO c05_fixture_reader;
SQL
pg_dump -h /tmp -U postgres -d postgres -Fc -n c05_fixture -f /tmp/c05-fixture.dump
createdb -h /tmp -U postgres -T template0 c05_fixture_restore
pg_restore -h /tmp -U postgres -d c05_fixture_restore --exit-on-error /tmp/c05-fixture.dump
psql -X -h /tmp -U postgres -d c05_fixture_restore -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
DO $$ BEGIN
  IF (SELECT count(*) FROM c05_fixture.attachment) <> 2 OR
     (SELECT encode(bytes, 'hex') FROM c05_fixture.attachment WHERE id = 1) <> '000102ff' THEN
    RAISE EXCEPTION 'Fixture bytes/count mismatch';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'c05_fixture' AND c.relname = 'attachment' AND c.relrowsecurity
      AND pg_get_userbyid(c.relowner) = 'postgres') THEN
    RAISE EXCEPTION 'Fixture owner/RLS mismatch';
  END IF;
  BEGIN
    INSERT INTO c05_fixture.attachment VALUES (3, 99, 'invalid parent', '\x00');
    RAISE EXCEPTION 'Foreign key not enforced';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO c05_fixture.attachment VALUES (3, 1, '', '\x00');
    RAISE EXCEPTION 'Check constraint not enforced';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
SET ROLE c05_fixture_reader;
DO $$ BEGIN
  IF (SELECT count(*) FROM c05_fixture.attachment) <> 1 OR
     (SELECT id FROM c05_fixture.attachment) <> 1 THEN RAISE EXCEPTION 'RLS not enforced'; END IF;
  BEGIN
    INSERT INTO c05_fixture.attachment VALUES (3, 1, 'not allowed', '\x00');
    RAISE EXCEPTION 'Unexpected write grant';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SQL
psql -X -h /tmp -U postgres -d postgres -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT json_build_object(
  'serverVersion', current_setting('server_version'),
  'serverVersionNumber', current_setting('server_version_num')::int,
  'listenAddresses', current_setting('listen_addresses'),
  'cronLaunchActiveJobs', current_setting('cron.launch_active_jobs'),
  'availableExtensions', (
    SELECT json_agg(json_build_object('name', name, 'version', version) ORDER BY name, version)
    FROM pg_available_extension_versions
    WHERE name IN ('pg_cron','pg_net','pg_stat_statements','pgcrypto','plpgsql','postgis','supabase_vault','uuid-ossp')
  ),
  'installedExtensions', (
    SELECT json_agg(json_build_object('name', extname, 'version', extversion) ORDER BY extname)
    FROM pg_extension
  ),
  'syntheticArchiveRoundTrip', true,
  'syntheticRestoredBytesAndCountsMatch', true,
  'syntheticOwnerAndRlsPreserved', true,
  'syntheticForeignKeyAndCheckEnforced', true,
  'syntheticReaderRestrictedAndWriteDenied', true,
  'sourceBackupOrStorageRestored', false,
  'onlyLoopbackOrDisabledKernelTunnels', true,
  'externalRoutesAbsent', true,
  'externalConnectionRejected', true,
  'unprivilegedContainerUser', true,
  'effectiveCapabilitiesEmpty', true,
  'noNewPrivileges', true,
  'seccompFilteringActive', true,
  'ephemeralDataOnTmpfs', true,
  'hostFilesystemNotMounted', true,
  'dockerSocketNotMounted', true,
  'realBackupDataLoaded', false
);
SQL
