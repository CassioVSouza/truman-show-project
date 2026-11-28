// Mind slice B (decisions 52/60): the Resident's own notes, hand-drawn maps and unsent writing. Pure, no I/O.
// Everything here is the Resident's own words, kept as written. Nothing is seeded, capped by topic or judged.
// A revision is a NEW note pointing at the old one; the old one stays (append-only), it is just no longer the
// current version. Unsent writing is public in the log per hard rule 6 but is never sent anywhere.
import { tokenize } from "./index";

export type NoteKind = "note" | "map" | "draft";

export interface NoteItem {
  id: number;
  /** World minutes when written. */
  created_t: number;
  kind: NoteKind;
  title: string | null;
  text: string;
  /** Who an unsent piece was addressed to (the Resident's own words). */
  to?: string | null;
  /** Id of the earlier note this one rewrites. */
  revises?: number | null;
  /** Id of a later note that rewrites this one (set when that note is written). */
  superseded_by?: number | null;
  /** Last time the Resident looked at it again (world minutes). */
  last_read_t?: number | null;
}

export interface NewNote {
  kind: NoteKind;
  title?: string | null;
  text: string;
  to?: string | null;
  revises?: number | null;
}

/** Adds a note. A valid `revises` links to the old one and marks it superseded; a bad id is simply ignored. */
export function addNote(
  notes: readonly NoteItem[],
  nextId: number,
  nowT: number,
  d: NewNote,
): { notes: NoteItem[]; note: NoteItem; next_id: number } {
  const old = d.revises != null ? notes.find((n) => n.id === d.revises) : undefined;
  const note: NoteItem = {
    id: nextId,
    created_t: nowT,
    kind: d.kind,
    title: d.title?.trim() ? d.title.trim() : null,
    text: d.text,
    to: d.to?.trim() ? d.to.trim() : null,
    revises: old ? old.id : null,
    superseded_by: null,
  };
  const next = notes.map((n) => (old && n.id === old.id ? { ...n, superseded_by: nextId } : n));
  return { notes: [...next, note], note, next_id: nextId + 1 };
}

export interface NoteRecallOptions {
  queryText: string;
  nowT: number;
  /** Most notes shown. Display size only (token economy), not a limit on how many can be kept. */
  limit: number;
}

const SNIPPET = 360;

/**
 * Current versions only, scored by word overlap with what the Resident perceives and thinks about now,
 * plus a mild recency bonus so a fresh note is not lost. Returns prose lines for the prompt and the ids shown.
 */
export function recallNotes(
  notes: readonly NoteItem[],
  o: NoteRecallOptions,
): { lines: string[]; ids: number[] } {
  const q = tokenize(o.queryText);
  const current = notes.filter((n) => n.superseded_by == null);
  const scored = current.map((n) => {
    const toks = tokenize(`${n.title ?? ""} ${n.text}`);
    let hit = 0;
    for (const t of q) if (toks.has(t)) hit++;
    const overlap = q.size ? hit / Math.sqrt(q.size * Math.max(1, toks.size)) : 0;
    const ageDays = Math.max(0, o.nowT - n.created_t) / 1440;
    return { n, s: overlap * 2 + 0.5 * Math.exp(-ageDays / 2) };
  });
  scored.sort((a, b) => b.s - a.s || b.n.id - a.n.id);
  const shown = scored.slice(0, Math.max(0, o.limit)).map((x) => x.n);
  return { lines: shown.map(noteLine), ids: shown.map((n) => n.id) };
}

export function noteLine(n: NoteItem): string {
  const body = n.text.length > SNIPPET ? `${n.text.slice(0, SNIPPET)}...` : n.text;
  const head =
    n.kind === "map"
      ? `My drawing ${n.id}`
      : n.kind === "draft"
        ? `Something I wrote and kept ${n.to ? `(for ${n.to}) ` : ""}${n.id}`
        : `My note ${n.id}`;
  return `${head}${n.title ? ` "${n.title}"` : ""}: ${body}`;
}

/** Marks notes as looked at again (a recalled note is one the Resident has just reread). */
export function touchNotes(
  notes: readonly NoteItem[],
  ids: readonly number[],
  nowT: number,
): NoteItem[] {
  const s = new Set(ids);
  return notes.map((n) => (s.has(n.id) ? { ...n, last_read_t: nowT } : n));
}
