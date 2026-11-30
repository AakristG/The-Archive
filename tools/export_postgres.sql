-- Export a live PostgreSQL schema + query statistics into The Archive's JSON format.
-- (Stretch goal "live connection to a real database", done as an export so the site stays static.)
--
-- Usage (psql):
--   psql -X -A -t -v schema=public -v part=schema -f tools/export_postgres.sql -o data/schema.json   "dbname=mydb"
--   psql -X -A -t -v part=log                     -f tools/export_postgres.sql -o data/querylog.json "dbname=mydb"
--
-- Notes
--   * rowCount comes from pg_stat_user_tables.n_live_tup, an estimate kept by the statistics
--     system. That's fine for cabinet height. Run ANALYZE first on a freshly loaded database.
--   * Only the first column of a composite foreign key is exported (one cable per FK).
--   * The query log needs the pg_stat_statements extension (listed in shared_preload_libraries and
--     created with CREATE EXTENSION pg_stat_statements). Its statements are normalized ($1, $2 ...),
--     which The Archive handles.
--   * Cabinet positions aren't exported; the app lays tables out on a grid. Add "position": [x, z]
--     to tables in the JSON by hand to group them.

\if :{?part}
\else
  \set part schema
\endif
\if :{?schema}
\else
  \set schema public
\endif

SELECT (:'part' = 'log') AS export_log \gset

\if :export_log

SELECT json_build_object('queries', COALESCE(json_agg(json_build_object('sql', q.query, 'calls', q.calls)), '[]'::json))
FROM (
  SELECT query, calls
  FROM pg_stat_statements
  WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
  ORDER BY calls DESC
  LIMIT 300
) q;

\else

SELECT json_build_object(
  'name', current_database() || '.' || :'schema',
  'tables', COALESCE((
    SELECT json_agg(json_build_object(
      'name', c.relname,
      'rowCount', GREATEST(COALESCE(s.n_live_tup, 0), 0),
      'columns', (
        SELECT json_agg(json_build_object('name', a.attname, 'type', format_type(a.atttypid, a.atttypmod)) ORDER BY a.attnum)
        FROM pg_attribute a
        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped),
      'primaryKey', (
        SELECT json_agg(a.attname ORDER BY k.ord)
        FROM pg_constraint con
        CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
        JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
        WHERE con.conrelid = c.oid AND con.contype = 'p'),
      'indexes', (
        SELECT json_agg(json_build_object('name', ic.relname, 'unique', i.indisunique, 'definition', pg_get_indexdef(i.indexrelid)))
        FROM pg_index i
        JOIN pg_class ic ON ic.oid = i.indexrelid
        WHERE i.indrelid = c.oid)
    ) ORDER BY c.relname)
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_stat_user_tables s ON s.relid = c.oid
    WHERE n.nspname = :'schema' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
  ), '[]'::json),
  'foreignKeys', COALESCE((
    SELECT json_agg(json_build_object(
      'from', json_build_object('table', src.relname, 'column', sa.attname),
      'to',   json_build_object('table', dst.relname, 'column', da.attname)))
    FROM pg_constraint con
    JOIN pg_class src ON src.oid = con.conrelid
    JOIN pg_class dst ON dst.oid = con.confrelid
    JOIN pg_namespace n  ON n.oid  = src.relnamespace
    JOIN pg_namespace dn ON dn.oid = dst.relnamespace
    JOIN pg_attribute sa ON sa.attrelid = con.conrelid  AND sa.attnum = con.conkey[1]
    JOIN pg_attribute da ON da.attrelid = con.confrelid AND da.attnum = con.confkey[1]
    WHERE con.contype = 'f' AND n.nspname = :'schema' AND dn.nspname = :'schema'
  ), '[]'::json)
);

\endif
