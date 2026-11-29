-- Migration 0011 (decision 72): one-time "new life". ADDITIVE; nothing is deleted, no log row is ever removed.
--  * resident.life counts lives (1 = first). past_lives keeps a full copy of the dead Resident and its stored state.
--  * admin_new_life(): only when the Resident is dead, only once in total (life 1 -> 2), only under the tick lease.
--    The old life's log_entries are flagged hidden (so every live view, search and context hides them), the old kv state is
--    copied into past_lives, then the live kv state and the resident row are replaced by a fresh genesis.
--  * Death stays permanent: the resident trigger lets a dead row be replaced ONLY inside admin_new_life (transaction-local
--    setting) and only as life + 1. The dead individual is never revived; it lives on as the past_lives row.
--  * life_start() is '-infinity' in life 1 (no behaviour change) and the new birth time afterwards; api_list uses it to
--    keep the typed non-log tables (memories, organism, appraisals, decisions, traces, tools) to the current life.
SET search_path = public, extensions;

ALTER TABLE resident ADD COLUMN IF NOT EXISTS life int NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS past_lives (
  life int PRIMARY KEY, born_at timestamptz, died_at timestamptz,
  resident jsonb NOT NULL, kv jsonb NOT NULL, last_log_id bigint, archived_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE past_lives ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON past_lives FROM PUBLIC;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
  REVOKE ALL ON past_lives FROM service_role; END IF; END $$;

CREATE OR REPLACE FUNCTION life_start() RETURNS timestamptz LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce((SELECT CASE WHEN life > 1 THEN born_at ELSE '-infinity'::timestamptz END FROM resident WHERE id = 1),
                  '-infinity'::timestamptz);
$$;

CREATE OR REPLACE FUNCTION trg_resident_permanent_death() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'dead' AND NEW.status IS DISTINCT FROM 'dead' THEN
      IF NOT (coalesce(current_setting('truman.new_life', true), '') = 'on' AND OLD.life = 1 AND NEW.life = 2) THEN
        RAISE EXCEPTION 'resident is dead: death is permanent (status cannot change from dead)' USING ERRCODE = 'integrity_constraint_violation';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'resident row cannot be deleted or truncated' USING ERRCODE = 'integrity_constraint_violation';
END $$;

CREATE OR REPLACE FUNCTION public.admin_new_life(
  p_holder text, p_born_at timestamptz, p_mind jsonb, p_vitals jsonb
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  r resident%ROWTYPE; entry_id bigint; last_id bigint;
  protected text[] := ARRAY['lease', 'paused', 'kill_switch', 'budget'];
BEGIN
  PERFORM 1 FROM kv
    WHERE key = 'lease' AND value->>'holder' = p_holder
      AND (value->>'expires_at')::timestamptz > clock_timestamp()
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'busy'; END IF;

  SELECT * INTO r FROM resident WHERE id = 1 FOR UPDATE;
  IF NOT FOUND OR r.status IS DISTINCT FROM 'dead' THEN RETURN 'not_dead'; END IF;
  IF r.life >= 2 OR EXISTS (SELECT 1 FROM past_lives) THEN RETURN 'already_used'; END IF;

  SELECT coalesce(max(id), 0) INTO last_id FROM log_entries;
  INSERT INTO past_lives (life, born_at, died_at, resident, kv, last_log_id)
  VALUES (r.life, r.born_at, (SELECT max(d.died_at) FROM deaths d), to_jsonb(r),
          coalesce((SELECT jsonb_object_agg(key, value) FROM kv WHERE key <> ALL (protected)), '{}'::jsonb), last_id);

  -- Hide, never delete: the old life stays in the DB and the export, but out of every live view.
  UPDATE log_entries SET hidden = true WHERE id <= last_id AND NOT hidden;
  DELETE FROM kv WHERE key <> ALL (protected);   -- stored state only; fully copied into past_lives.kv above

  PERFORM set_config('truman.new_life', 'on', true);
  UPDATE resident SET life = r.life + 1, status = 'running', phase = 'unaware', born_at = p_born_at,
    station = p_mind->>'station', x = (p_mind#>>'{pos,x}')::real, z = (p_mind#>>'{pos,z}')::real,
    heading = (p_mind#>>'{pos,heading}')::real, temperament = p_mind#>'{organism,temperament}',
    organism = p_mind#>'{organism,state}', physiology = p_mind->'physiology', vitals = p_vitals, skills = p_mind->'skills',
    active_plan = NULL, last_tick_at = NULL, seq = 0
  WHERE id = 1;
  PERFORM set_config('truman.new_life', 'off', true);

  INSERT INTO kv (key, value) VALUES ('world_seed', p_mind->'seed'), ('mind', p_mind);

  INSERT INTO log_entries (ts, kind, category, text, data)
  VALUES (p_born_at, 'system', 'lab', 'admin new life', jsonb_build_object('admin', 'new_life', 'life', r.life + 1))
  RETURNING id INTO entry_id;
  INSERT INTO events (t_start, t_end, kind, actor, data, log_id)
  VALUES (p_born_at, p_born_at, 'status', 'world', jsonb_build_object('status', api_status()->'status'), entry_id);
  RETURN 'started';
END $$;

REVOKE ALL ON FUNCTION public.admin_new_life(text, timestamptz, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_new_life(text, timestamptz, jsonb, jsonb) TO service_role;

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
      FROM tool_calls c WHERE c.ts >= life_start() AND (p_before IS NULL OR c.id < p_before) ORDER BY c.id DESC LIMIT n) s;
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
    REVOKE ALL ON FUNCTION api_list(text, bigint, int, text, timestamptz, timestamptz) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION api_list(text, bigint, int, text, timestamptz, timestamptz) TO service_role;
    REVOKE ALL ON FUNCTION life_start() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION life_start() TO service_role;
    GRANT SELECT, INSERT, UPDATE ON past_lives TO service_role;
  END IF;
END $$;
