-- prod_readonly_check_0010.sql : READ-ONLY post-deploy check for migration 0010_memory_fade.sql on the live Supabase database.
--
-- Safe to paste into the Supabase SQL editor. ONE SELECT statement: no INSERT/UPDATE/DELETE/TRUNCATE/DDL, no psql
-- meta-commands, no temp objects, no function calls beyond catalog/privilege inspection and count(*).
-- Result: one table (check_name, ok, detail), ordered by ok then check_name. Every row should have ok = true.
-- (The faded/active counts and the memories row count are informational rows: ok is always true.)

WITH
roles_(r) AS (VALUES ('anon'), ('authenticated'), ('public')),
locked(t) AS (VALUES ('notes'), ('habits'), ('memories')),
svc(t) AS (VALUES ('notes'), ('habits'), ('memories'), ('viewer_presence')),
cols(col, typ, dflt) AS (VALUES
  ('faded_at',       'timestamp with time zone', NULL),
  ('strength',       'real',                     '1'),
  ('origin_ids',     'bigint[]',                 '{}'),
  ('superseded_by',  'bigint',                   NULL)),
colinfo AS (
  SELECT c.col, c.typ AS want_typ, c.dflt AS want_dflt,
         format_type(a.atttypid, a.atttypmod) AS have_typ,
         pg_get_expr(d.adbin, d.adrelid) AS have_dflt,
         a.attnotnull
  FROM cols c
  LEFT JOIN pg_attribute a ON a.attrelid = to_regclass('public.memories') AND a.attname = c.col AND NOT a.attisdropped
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum),
checks AS (
  -- 1. memories columns, types, defaults
  SELECT 'memories column ' || col AS check_name,
         have_typ = want_typ
           AND (CASE col
                  WHEN 'strength'   THEN attnotnull AND have_dflt ~ '^1(::real)?$|^1\.0'
                  WHEN 'origin_ids' THEN attnotnull AND have_dflt LIKE '''{}''::bigint[]%'
                  ELSE true END) AS ok,
         coalesce(have_typ, 'MISSING') || ' default=' || coalesce(have_dflt, 'none') || ' notnull=' || coalesce(attnotnull::text, '?') AS detail
  FROM colinfo
  UNION ALL
  -- 2. strength CHECK constraint on memories
  SELECT 'memories strength CHECK constraint',
         EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = to_regclass('public.memories') AND k.contype = 'c'
                   AND pg_get_constraintdef(k.oid) ILIKE '%strength%'),
         coalesce((SELECT string_agg(pg_get_constraintdef(k.oid), '; ') FROM pg_constraint k
                    WHERE k.conrelid = to_regclass('public.memories') AND k.contype = 'c'
                      AND pg_get_constraintdef(k.oid) ILIKE '%strength%'), 'MISSING')
  UNION ALL
  -- 3. superseded_by foreign key to memories
  SELECT 'memories superseded_by FK',
         EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = to_regclass('public.memories') AND k.contype = 'f'
                   AND pg_get_constraintdef(k.oid) ILIKE '%superseded_by%'),
         coalesce((SELECT string_agg(pg_get_constraintdef(k.oid), '; ') FROM pg_constraint k
                    WHERE k.conrelid = to_regclass('public.memories') AND k.contype = 'f'
                      AND pg_get_constraintdef(k.oid) ILIKE '%superseded_by%'), 'MISSING')
  UNION ALL
  -- 4. partial index
  SELECT 'index memories_active_idx exists',
         EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'memories_active_idx'),
         coalesce((SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'memories_active_idx'), 'MISSING')
  UNION ALL
  -- 5. notes / habits exist, RLS on, zero policies
  SELECT 'table ' || t || ': exists, RLS on, zero policies',
         to_regclass('public.' || t) IS NOT NULL
           AND coalesce((SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = to_regclass('public.' || t)), false)
           AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t),
         CASE WHEN to_regclass('public.' || t) IS NULL THEN 'MISSING'
              ELSE 'rls=' || (SELECT c.relrowsecurity::text FROM pg_class c WHERE c.oid = to_regclass('public.' || t))
                   || ' policies=' || (SELECT count(*)::text FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t) END
  FROM (VALUES ('notes'), ('habits')) AS nh(t)
  UNION ALL
  -- 6. anon/authenticated/public: no table privileges on notes/habits/memories
  SELECT 'no table privileges for anon/authenticated/PUBLIC: ' || l.t,
         to_regclass('public.' || l.t) IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM roles_ WHERE has_table_privilege(roles_.r, to_regclass('public.' || l.t),
                             'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
         CASE WHEN to_regclass('public.' || l.t) IS NULL THEN 'table missing'
              ELSE coalesce((SELECT string_agg(roles_.r, ',') FROM roles_
                              WHERE has_table_privilege(roles_.r, to_regclass('public.' || l.t),
                                    'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')), 'none have any') END
  FROM locked l
  UNION ALL
  -- 7. anon/authenticated/public: no sequence privileges (sequences owned by the id column)
  SELECT 'no sequence privileges for anon/authenticated/PUBLIC: ' || l.t,
         pg_get_serial_sequence('public.' || l.t, 'id') IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM roles_ WHERE has_sequence_privilege(roles_.r, pg_get_serial_sequence('public.' || l.t, 'id'),
                             'USAGE,SELECT,UPDATE')),
         CASE WHEN pg_get_serial_sequence('public.' || l.t, 'id') IS NULL THEN 'sequence missing'
              ELSE pg_get_serial_sequence('public.' || l.t, 'id') || ': ' ||
                   coalesce((SELECT string_agg(roles_.r, ',') FROM roles_
                              WHERE has_sequence_privilege(roles_.r, pg_get_serial_sequence('public.' || l.t, 'id'),
                                    'USAGE,SELECT,UPDATE')), 'none have any') END
  FROM locked l
  UNION ALL
  -- 8. service_role: SELECT/INSERT/UPDATE yes, DELETE/TRUNCATE no
  SELECT 'service_role SELECT/INSERT/UPDATE but not DELETE/TRUNCATE: ' || s.t,
         to_regclass('public.' || s.t) IS NOT NULL
           AND has_table_privilege('service_role', to_regclass('public.' || s.t), 'SELECT')
           AND has_table_privilege('service_role', to_regclass('public.' || s.t), 'INSERT')
           AND has_table_privilege('service_role', to_regclass('public.' || s.t), 'UPDATE')
           AND NOT has_table_privilege('service_role', to_regclass('public.' || s.t), 'DELETE')
           AND NOT has_table_privilege('service_role', to_regclass('public.' || s.t), 'TRUNCATE'),
         CASE WHEN to_regclass('public.' || s.t) IS NULL THEN 'table missing'
              ELSE 'select=' || has_table_privilege('service_role', to_regclass('public.' || s.t), 'SELECT')
                   || ' insert=' || has_table_privilege('service_role', to_regclass('public.' || s.t), 'INSERT')
                   || ' update=' || has_table_privilege('service_role', to_regclass('public.' || s.t), 'UPDATE')
                   || ' delete=' || has_table_privilege('service_role', to_regclass('public.' || s.t), 'DELETE')
                   || ' truncate=' || has_table_privilege('service_role', to_regclass('public.' || s.t), 'TRUNCATE') END
  FROM svc s
  UNION ALL
  -- 9. informational data checks (ok is always true; read the detail)
  SELECT 'memories faded vs active (info)', true,
         'faded=' || count(*) FILTER (WHERE faded_at IS NOT NULL)::text || ' active=' || count(*) FILTER (WHERE faded_at IS NULL)::text
  FROM memories
  UNION ALL
  SELECT 'memories row count (info)', true, count(*)::text || ' rows' FROM memories)
SELECT check_name, ok, detail FROM checks ORDER BY ok, check_name;
