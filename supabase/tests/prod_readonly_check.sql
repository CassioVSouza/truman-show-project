-- prod_readonly_check.sql : READ-ONLY post-deploy check for the live Supabase database (after migrations 0008 and 0009).
--
-- Safe to paste into the Supabase SQL editor. It is ONE SELECT statement: no INSERT/UPDATE/DELETE/TRUNCATE/DDL,
-- no psql meta-commands, no temp objects, and it calls only read-only (STABLE) functions: api_log, api_list,
-- translation_untranslated. It never calls usage_try*, usage_refund, translation_put, log writers or admin_*.
-- It is a single statement on purpose: the editor shows only the last result, so there is no BEGIN/ROLLBACK wrapper.
-- Result: one table (check_name, ok, detail). Every row should have ok = true. If a function call raises an error,
-- the whole query errors (that is itself a failure; report the message).
--
-- DO NOT paste or run supabase/tests/schema_test.sql anywhere but a throwaway LOCAL database (supabase/tests/run.sh):
-- it uses psql meta-commands, starts/kills a Resident and writes append-only data.

WITH
sigs(sig) AS (VALUES
  ('public.api_log(text,text,bigint,bigint,int,text)'),
  ('public.api_list(text,bigint,int,text,timestamptz,timestamptz)'),
  ('public.translation_source(text,bigint)'),
  ('public.translation_untranslated(int,text,int)'),
  ('public.usage_try_reserved(text,int,int)'),
  ('public.usage_refund(text)')),
resolved AS (SELECT sig, to_regprocedure(sig) AS fn FROM sigs),
roles_(r) AS (VALUES ('anon'), ('authenticated'), ('public')),
calls AS (
  SELECT 'api_log(thought,5)' AS nm, api_log('thought', NULL, NULL, 0, 5, 'en') AS j
  UNION ALL SELECT 'api_log(all,5)', api_log(NULL, NULL, NULL, 0, 5, 'en')
  UNION ALL SELECT 'api_list(journal)', api_list('journal', NULL, 5, 'en')
  UNION ALL SELECT 'api_list(dreams)', api_list('dreams', NULL, 5, 'en')
  UNION ALL SELECT 'api_list(beliefs)', api_list('beliefs', NULL, 5, 'en')
  UNION ALL SELECT 'api_list(searches)', api_list('searches', NULL, 5, 'en')
  UNION ALL SELECT 'api_list(ideas)', api_list('ideas', NULL, 5, 'en')
  UNION ALL SELECT 'api_list(errors)', api_list('errors', NULL, 5, 'en')
  UNION ALL SELECT 'api_list(memories)', api_list('memories', NULL, 5, 'en')
  UNION ALL SELECT 'translation_untranslated', translation_untranslated(5, 'pt', 1800)),
elems AS (
  SELECT c.nm, e.ord, (e.v->>'id')::bigint AS id, e.v->>'entity' AS entity,
         lag((e.v->>'id')::bigint) OVER (PARTITION BY c.nm, e.v->>'entity' ORDER BY e.ord) AS prev_id
  FROM calls c CROSS JOIN LATERAL jsonb_array_elements(c.j) WITH ORDINALITY AS e(v, ord)),
nm_list AS (SELECT nm FROM calls),
checks AS (
  -- 1. new signatures exist
  SELECT 'fn exists: ' || sig AS check_name, fn IS NOT NULL AS ok, coalesce(fn::text, 'MISSING') AS detail FROM resolved
  UNION ALL
  -- 2. old api_log signatures are gone (only the 6-arg overload remains)
  SELECT 'old api_log signatures gone',
         (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'api_log') = 1,
         (SELECT coalesce(string_agg(p.oid::regprocedure::text, '; '), 'none') FROM pg_proc p
           WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'api_log')
  UNION ALL
  -- 3. anon / authenticated / PUBLIC cannot execute
  SELECT 'no exec for anon/authenticated/PUBLIC: ' || sig,
         fn IS NOT NULL AND NOT EXISTS (SELECT 1 FROM roles_ WHERE has_function_privilege(roles_.r, fn, 'EXECUTE')),
         CASE WHEN fn IS NULL THEN 'function missing'
              ELSE coalesce((SELECT string_agg(r, ',') FROM roles_ WHERE has_function_privilege(roles_.r, fn, 'EXECUTE')), 'none can execute') END
  FROM resolved
  UNION ALL
  -- 4. service_role can execute
  SELECT 'service_role can exec: ' || sig, fn IS NOT NULL AND has_function_privilege('service_role', fn, 'EXECUTE'),
         CASE WHEN fn IS NULL THEN 'function missing' ELSE 'checked' END
  FROM resolved
  UNION ALL
  -- 5. RLS enabled on every public table
  SELECT 'RLS enabled on all public tables',
         NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') AND NOT c.relrowsecurity),
         coalesce((SELECT 'without RLS: ' || string_agg(c.relname, ',') FROM pg_class c
                    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') AND NOT c.relrowsecurity),
                  (SELECT count(*)::text || ' tables, all with RLS' FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p')))
  UNION ALL
  -- 6. no policies for anon/authenticated/PUBLIC
  SELECT 'no policies for anon/authenticated/public',
         NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.roles && ARRAY['anon','authenticated','public']::name[]),
         coalesce((SELECT string_agg(p.tablename || '.' || p.policyname, ',') FROM pg_policies p
                    WHERE p.schemaname = 'public' AND p.roles && ARRAY['anon','authenticated','public']::name[]), 'no such policies')
  UNION ALL
  -- 7. no table grants for anon/authenticated
  SELECT 'no table grants for anon/authenticated',
         NOT EXISTS (SELECT 1 FROM pg_class c, roles_ WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p','v','m')
                       AND roles_.r <> 'public' AND has_table_privilege(roles_.r, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
         coalesce((SELECT string_agg(DISTINCT c.relname || ':' || roles_.r, ',') FROM pg_class c, roles_
                    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p','v','m') AND roles_.r <> 'public'
                      AND has_table_privilege(roles_.r, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')), 'none')
  UNION ALL
  -- 8. index from 0008
  SELECT 'index log_tool_search_idx exists',
         EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'log_tool_search_idx'),
         coalesce((SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'log_tool_search_idx'), 'MISSING')
  UNION ALL
  -- 9. read-only calls: newest first (ids descending, per entity), no hidden rows, returned without error
  SELECT 'newest first: ' || n.nm,
         NOT EXISTS (SELECT 1 FROM elems e WHERE e.nm = n.nm AND e.prev_id IS NOT NULL AND e.id >= e.prev_id),
         CASE WHEN EXISTS (SELECT 1 FROM elems e WHERE e.nm = n.nm) THEN (SELECT count(*)::text || ' rows' FROM elems e WHERE e.nm = n.nm) ELSE 'no rows' END
  FROM nm_list n
  UNION ALL
  SELECT 'no hidden rows: ' || n.nm,
         NOT EXISTS (SELECT 1 FROM elems e JOIN log_entries l ON l.id = e.id
                      WHERE e.nm = n.nm AND l.hidden AND coalesce(e.entity, 'log_entries') <> 'memories' AND n.nm <> 'api_list(memories)'),
         CASE WHEN EXISTS (SELECT 1 FROM elems e WHERE e.nm = n.nm) THEN 'checked' ELSE 'no rows' END
  FROM nm_list n)
SELECT check_name, ok, detail FROM checks ORDER BY ok, check_name;
