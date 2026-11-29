-- Migration 0012 (decision 79): follow-ups to the new life. ADDITIVE; replaces functions only, deletes nothing.
--  * admin_set_hidden: unhide of a log row of a PAST life is refused (returns false; the row stays hidden). Hide is always allowed.
--  * translation_untranslated: only current-life rows (log ids after the last past life, memories since life_start()).
--  * api_list('tools'): honours the hide flag of the matching log twin (same tick and tool). Life 1 behaviour unchanged.
SET search_path = public, extensions;

CREATE OR REPLACE FUNCTION admin_set_hidden(p_id bigint, p_hidden boolean) RETURNS boolean
LANGUAGE sql SET search_path = public AS $$
  WITH u AS (
    UPDATE log_entries SET hidden = p_hidden
    WHERE id = p_id AND (p_hidden OR id > coalesce((SELECT max(last_log_id) FROM past_lives), 0))
    RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM u);
$$;

CREATE OR REPLACE FUNCTION translation_untranslated(p_lim int DEFAULT 5, p_lang text DEFAULT 'pt', p_max_chars int DEFAULT 1800)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM (
    SELECT * FROM (
      SELECT CASE l.kind WHEN 'journal' THEN 'journal' WHEN 'dream' THEN 'dreams' WHEN 'belief' THEN 'beliefs' ELSE 'log_entries' END AS entity,
             l.id, l.text, 0 AS src
      FROM log_entries l
      WHERE NOT l.hidden
        AND l.id > coalesce((SELECT max(last_log_id) FROM past_lives), 0)
        AND (l.kind IN ('thought','action','journal','dream','belief','idea') OR (l.kind = 'tool_call' AND l.data->>'tool' = 'web_search'))
        AND l.id > (SELECT coalesce(max(id), 0) FROM log_entries) - 3000
        AND l.text IS NOT NULL AND btrim(l.text) <> '' AND length(l.text) <= p_max_chars
        AND NOT EXISTS (SELECT 1 FROM translations t
                        WHERE t.lang = p_lang AND t.entity_id = l.id
                          AND t.entity = CASE l.kind WHEN 'journal' THEN 'journal' WHEN 'dream' THEN 'dreams' WHEN 'belief' THEN 'beliefs' ELSE 'log_entries' END)
      UNION ALL
      SELECT 'memories', m.id, m.text, 1
      FROM memories m
      WHERE m.created_at >= life_start()
        AND m.id > (SELECT coalesce(max(id), 0) FROM memories) - 1000
        AND m.text IS NOT NULL AND btrim(m.text) <> '' AND length(m.text) <= p_max_chars
        AND NOT EXISTS (SELECT 1 FROM translations t WHERE t.lang = p_lang AND t.entity = 'memories' AND t.entity_id = m.id)
    ) u ORDER BY u.src, u.id DESC LIMIT least(greatest(coalesce(p_lim, 5), 1), 20)
  ) x;
$$;

CREATE OR REPLACE FUNCTION api_list(p_what text, p_before bigint DEFAULT NULL, p_lim int DEFAULT 30, p_lang text DEFAULT 'en',
                                    p_from timestamptz DEFAULT NULL, p_to timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public, extensions AS $$
DECLARE n int := least(greatest(coalesce(p_lim, 30), 1), 100); r jsonb;
BEGIN
  IF p_what = 'journal' THEN
    -- Source of truth is the append-only log (kind 'journal'); the legacy `journal` table is never written by tick_commit.
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT l.id, l.ts AS created_at, l.text, l.id AS log_id,
             (SELECT t.text FROM translations t WHERE p_lang <> 'en' AND t.entity = 'journal' AND t.entity_id = l.id AND t.lang = p_lang) AS translated
      FROM log_entries l
      WHERE l.kind = 'journal' AND NOT l.hidden AND (p_before IS NULL OR l.id < p_before) ORDER BY l.id DESC LIMIT n) s;
  ELSIF p_what = 'dreams' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT l.id, l.ts AS created_at, l.text, (l.data->>'spawned_question') AS spawned_question,
             (SELECT t.text FROM translations t WHERE p_lang <> 'en' AND t.entity = 'dreams' AND t.entity_id = l.id AND t.lang = p_lang) AS translated
      FROM log_entries l
      WHERE l.kind = 'dream' AND NOT l.hidden AND (p_before IS NULL OR l.id < p_before) ORDER BY l.id DESC LIMIT n) s;
  ELSIF p_what = 'beliefs' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT l.id, l.ts AS created_at, l.text AS hypothesis,
             CASE WHEN jsonb_typeof(l.data->'confidence') = 'number' THEN (l.data->>'confidence')::float8 ELSE NULL END AS confidence,
             l.data->>'evidence' AS evidence,
             (SELECT t.text FROM translations t WHERE p_lang <> 'en' AND t.entity = 'beliefs' AND t.entity_id = l.id AND t.lang = p_lang) AS translated
      FROM log_entries l
      WHERE l.kind = 'belief' AND NOT l.hidden AND (p_before IS NULL OR l.id < p_before) ORDER BY l.id DESC LIMIT n) s;
  ELSIF p_what = 'searches' THEN
    -- The Resident's web searches, newest first. Hidden entries are excluded.
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT l.id, l.ts, l.tick_id, l.text AS query, coalesce((l.data->>'ok')::boolean, false) AS ok,
             CASE WHEN jsonb_typeof(l.data->'status') = 'number' THEN (l.data->>'status')::int ELSE NULL END AS status,
             CASE WHEN jsonb_typeof(l.data->'results') = 'array' THEN l.data->'results' ELSE '[]'::jsonb END AS results,
             l.caused_by,
             (SELECT t.text FROM translations t WHERE p_lang <> 'en' AND t.entity = 'log_entries' AND t.entity_id = l.id AND t.lang = p_lang) AS translated
      FROM log_entries l
      WHERE l.kind = 'tool_call' AND l.data->>'tool' = 'web_search' AND NOT l.hidden AND (p_before IS NULL OR l.id < p_before)
      ORDER BY l.id DESC LIMIT n) s;
  ELSIF p_what = 'memories' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT m.id, m.created_at, m.kind, m.text, m.source_url, m.importance, m.topic, m.body_snapshot,
             (SELECT t.text FROM translations t WHERE p_lang <> 'en' AND t.entity = 'memories' AND t.entity_id = m.id AND t.lang = p_lang) AS translated
      FROM memories m WHERE m.created_at >= life_start() AND (p_before IS NULL OR m.id < p_before) ORDER BY m.id DESC LIMIT n) s;
  ELSIF p_what = 'ideas' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT l.id, l.ts, l.kind, l.text, l.data, l.caused_by,
             (SELECT t.text FROM translations t WHERE p_lang <> 'en' AND t.entity = 'log_entries' AND t.entity_id = l.id AND t.lang = p_lang) AS translated
      FROM log_entries l WHERE l.kind IN ('idea', 'question') AND NOT l.hidden AND (p_before IS NULL OR l.id < p_before)
      ORDER BY l.id DESC LIMIT n) s;
  ELSIF p_what = 'organism' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT o.id, o.ts, o.tick_id, o.organism, o.physiology, o.emotion_top3 FROM organism_samples o
      WHERE o.ts >= life_start() AND (p_before IS NULL OR o.id < p_before) AND (p_from IS NULL OR o.ts >= p_from) AND (p_to IS NULL OR o.ts <= p_to)
      ORDER BY o.id DESC LIMIT n) s;
  ELSIF p_what = 'appraisals' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT a.id, a.ts, a.tick_id, a.stimulus_log_id, a.dims, a.source FROM appraisals a
      LEFT JOIN log_entries l ON l.id = a.stimulus_log_id
      WHERE a.ts >= life_start() AND (a.stimulus_log_id IS NULL OR NOT l.hidden) AND (p_before IS NULL OR a.id < p_before) ORDER BY a.id DESC LIMIT n) s;
  ELSIF p_what = 'decisions' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT d.id, d.ts, d.tick_id, d.action, d.intent, d.expectation, d.outcome, d.outcome_review, d.prediction_error
      FROM decisions d WHERE d.ts >= life_start() AND (p_before IS NULL OR d.id < p_before) ORDER BY d.id DESC LIMIT n) s;
  ELSIF p_what = 'traces' THEN   -- metadata + short preview; full text via api_trace
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT t.id, t.ts, t.tick_id, t.role, t.provider, t.model, t.tokens_in, t.tokens_out, t.latency_ms, t.finish_reason, t.ok,
             t.archived_ref, left(t.response, 300) AS response_preview
      FROM llm_traces t WHERE t.ts >= life_start() AND (p_before IS NULL OR t.id < p_before) ORDER BY t.id DESC LIMIT n) s;
  ELSIF p_what = 'tools' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT c.id, c.ts, c.tick_id, c.tool, c.input, c.status, c.bytes, c.ok, c.error
      FROM tool_calls c WHERE c.ts >= life_start() AND (p_before IS NULL OR c.id < p_before)
        -- a call is hidden when its log twin (same tick and tool) exists and none of the twins is visible
        AND NOT (EXISTS (SELECT 1 FROM log_entries h WHERE h.kind = 'tool_call' AND h.tick_id = c.tick_id AND h.data->>'tool' = c.tool AND h.hidden)
                 AND NOT EXISTS (SELECT 1 FROM log_entries v WHERE v.kind = 'tool_call' AND v.tick_id = c.tick_id AND v.data->>'tool' = c.tool AND NOT v.hidden))
        ORDER BY c.id DESC LIMIT n) s;
  ELSIF p_what = 'errors' THEN
    SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC), '[]') INTO r FROM (
      SELECT l.id, l.ts, l.tick_id, l.kind, l.text, l.data, l.caused_by FROM log_entries l
      WHERE l.kind = 'error' AND NOT l.hidden AND (p_before IS NULL OR l.id < p_before) ORDER BY l.id DESC LIMIT n) s;
  ELSE
    RAISE EXCEPTION 'api_list: unknown list %', p_what USING ERRCODE = 'invalid_parameter_value';
  END IF;
  RETURN r;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON FUNCTION admin_set_hidden(bigint, boolean) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION admin_set_hidden(bigint, boolean) TO service_role;
    REVOKE ALL ON FUNCTION translation_untranslated(int, text, int) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION translation_untranslated(int, text, int) TO service_role;
    REVOKE ALL ON FUNCTION api_list(text, bigint, int, text, timestamptz, timestamptz) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION api_list(text, bigint, int, text, timestamptz, timestamptz) TO service_role;
  END IF;
END $$;
