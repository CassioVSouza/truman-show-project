-- Migration 0010 (decisions 52-53, mind slice A): soft forgetting. ADDITIVE ONLY, NOT yet applied to the cloud.
--  * memories: faded_at (set when strength falls below the tuned threshold; recall skips it, a strong cue or a
--    dream revives it by clearing it), strength (last computed retention 0..1), origin_ids (ids a dream was
--    recombined from), superseded_by (a later memory that replaces this one). Nothing is ever deleted.
--  * notes, habits: created now, UNUSED until mind slices B and C. Hidden layer / lab data; never shown to the Resident
--    as numbers. Same lockdown as every table: RLS on with no policies, no access for anon/authenticated,
--    service_role gets SELECT/INSERT/UPDATE only (no DELETE/TRUNCATE; hide with the flag).
-- Old rows default safely: faded_at NULL (active), strength 1, origin_ids empty.
SET search_path = public;

ALTER TABLE memories ADD COLUMN IF NOT EXISTS faded_at timestamptz;
ALTER TABLE memories ADD COLUMN IF NOT EXISTS strength real NOT NULL DEFAULT 1 CHECK (strength >= 0 AND strength <= 1);
ALTER TABLE memories ADD COLUMN IF NOT EXISTS origin_ids bigint[] NOT NULL DEFAULT '{}';
ALTER TABLE memories ADD COLUMN IF NOT EXISTS superseded_by bigint REFERENCES memories(id);
CREATE INDEX IF NOT EXISTS memories_active_idx ON memories (id DESC) WHERE faded_at IS NULL;

-- Resident-kept notes (slice B). Append-only in spirit: a revision is a new row pointing at the old one.
CREATE TABLE IF NOT EXISTS notes (
  id bigserial PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(),
  title text, text text NOT NULL, kind text NOT NULL DEFAULT 'note',   -- free label chosen by the Resident (e.g. map, list)
  revises bigint REFERENCES notes(id), log_id bigint REFERENCES log_entries(id),
  hidden boolean NOT NULL DEFAULT false
);
-- Habits that form from repetition (slice C). Hidden layer only: the Resident never reads these rows.
CREATE TABLE IF NOT EXISTS habits (
  id bigserial PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(),
  pattern text NOT NULL, context text, times_seen int NOT NULL DEFAULT 1,
  strength real NOT NULL DEFAULT 0 CHECK (strength >= 0 AND strength <= 1),
  last_seen_at timestamptz NOT NULL DEFAULT now(), hidden boolean NOT NULL DEFAULT false
);

ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE habits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON notes, habits FROM PUBLIC;
REVOKE ALL ON SEQUENCE notes_id_seq, habits_id_seq FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON notes, habits FROM %I', r);
      EXECUTE format('REVOKE ALL ON SEQUENCE notes_id_seq, habits_id_seq FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE ALL ON notes, habits FROM service_role;
    GRANT SELECT, INSERT, UPDATE ON notes, habits TO service_role;
    GRANT USAGE, SELECT ON SEQUENCE notes_id_seq, habits_id_seq TO service_role;
    -- 0007 left platform-default DELETE/TRUNCATE on viewer_presence; api_viewer_beat is SECURITY DEFINER so it is not needed.
    REVOKE DELETE, TRUNCATE ON viewer_presence FROM service_role;
  END IF;
END $$;
