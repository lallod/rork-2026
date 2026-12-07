SELECT
  pg_catalog.version() AS engine_version,
  current_setting('server_version') AS server_version,
  current_setting('server_version_num') AS server_version_num,
  current_database() AS database_name;
