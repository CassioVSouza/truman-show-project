// Memory v1 (doc 06 item 6, doc 08): encoding with appraisal + affect snapshot, recall by FTS/keyword +
// recency (forgetting curve) + importance + affective/state resonance, and forgetting/pruning. Pure, no I/O.
import type { OrganismState } from "@truman/organism";

export type MemoryKind = "discovery" | "experience" | "dream" | "lesson" | "reflection";

export interface AffectSnapshot {
  valence: number;
  arousal: number;
  stress_load: number;
  social_deprivation: number;
  info_hunger: number;
  pain: number;
}

export interface MemoryItem {
  id: number;
  /** World minutes since birth when encoded. */
  created_t: number;
  kind: MemoryKind;
  text: string;
  source_url?: string | null;
  /** 0..1 */
  importance: number;
  topic?: string | null;
  /** Hidden affect snapshot at encoding, used for state-dependent recall. */
  affect: AffectSnapshot;
  last_recalled_t: number | null;
  recall_count: number;
  // Decision 52 (soft fade). All optional so memories saved before this change load unchanged: a missing
  // `strength` is computed from the forgetting curve, a missing `faded_at` means active. Hidden layer only.
  /** Last computed retention, 0..1 (the recency curve at the last sweep). */
  strength?: number;
  /** World minute when it faded out of recall; null/absent = active. Never deleted, can be revived. */
  faded_at?: number | null;
  /** Ids of memories this one was recombined from (dreams). */
  origin_ids?: number[];
  superseded_by?: number | null;
}

export const MEMORY_CAP = 64;
/** Below this strength a memory fades out of recall (tuned rate; roughly 5 world days at middling importance). */
export const FADE_THRESHOLD = 0.08;
/** A faded memory returns only for a cue this strong (keywordScore), then counts as a revisit. */
export const REVIVE_CUE = 0.55;
/** Working-set bound for the mind blob only: the oldest-faded beyond this leave the blob, never the database. */
export const FADED_KEEP = 192;
const MAX_MEMORY_TEXT = 240;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "that",
  "this",
  "with",
  "from",
  "have",
  "was",
  "were",
  "are",
  "you",
  "your",
  "not",
  "but",
  "all",
  "can",
  "had",
  "her",
  "his",
  "one",
  "our",
  "out",
  "day",
  "get",
  "has",
  "him",
  "how",
  "man",
  "new",
  "now",
  "old",
  "see",
  "two",
  "way",
  "who",
  "did",
  "its",
  "let",
  "put",
  "say",
  "she",
  "too",
  "use",
  "will",
  "what",
  "when",
  "where",
  "which",
  "into",
  "some",
  "there",
  "then",
  "than",
  "them",
  "they",
  "been",
  "more",
  "very",
  "just",
  "about",
  "still",
  "around",
  "ahead",
  "left",
  "right",
]);

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function affectSnapshot(o: OrganismState): AffectSnapshot {
  return {
    valence: clamp(o.valence, -1, 1),
    arousal: clamp(o.arousal, 0, 1),
    stress_load: clamp(o.stress_load, 0, 1),
    social_deprivation: clamp(o.social_deprivation, 0, 1),
    info_hunger: clamp(o.info_hunger, 0, 1),
    pain: clamp(o.pain, 0, 1),
  };
}

/** Simple light stemmer + stop-word filter for FTS-like keyword matching in pure TS. */
export function tokenize(text: string): Set<string> {
  const out = new Set<string>();
  const words = text.toLowerCase().match(/[a-z]{3,}/g);
  if (!words) return out;
  for (let w of words) {
    if (STOP_WORDS.has(w)) continue;
    if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
    else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
    else if (w.length > 4 && w.endsWith("es")) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith("s")) w = w.slice(0, -1);
    if (w.length >= 3 && !STOP_WORDS.has(w)) out.add(w);
  }
  return out;
}

export function keywordScore(queryTokens: Set<string>, mem: MemoryItem): number {
  if (queryTokens.size === 0) return 0;
  const memTokens = tokenize(`${mem.text} ${mem.topic ?? ""}`);
  if (memTokens.size === 0) return 0;
  let hits = 0;
  for (const t of queryTokens) if (memTokens.has(t)) hits++;
  if (hits === 0) return 0;
  // Blend query coverage and memory density so short specific memories score well.
  const denom = Math.sqrt(queryTokens.size * memTokens.size);
  return clamp(hits / Math.max(1, denom), 0, 1);
}

/** Ebbinghaus-like forgetting curve: importance and repeated recall slow down decay. */
export function recencyScore(mem: MemoryItem, nowT: number): number {
  const refT = mem.last_recalled_t ?? mem.created_t;
  const ageHours = Math.max(0, (nowT - refT) / 60);
  const stabilityHours =
    24 * (1 + 2.5 * clamp(mem.importance, 0, 1) + 0.6 * Math.min(10, mem.recall_count));
  return Math.exp(-ageHours / stabilityHours);
}

export const isFaded = (m: MemoryItem): boolean => m.faded_at != null;

/** Strength of a memory now: the same forgetting curve; a revisit (recall or dream) resets it via last_recalled_t. */
export const strengthOf = (m: MemoryItem, nowT: number): number => recencyScore(m, nowT);

/** Affective / state-dependent resonance between encoding state and current state (0..1). */
export function affectResonance(a: AffectSnapshot, b: AffectSnapshot): number {
  const dValence = Math.abs(a.valence - b.valence) / 2;
  const dArousal = Math.abs(a.arousal - b.arousal);
  const dStress = Math.abs(a.stress_load - b.stress_load);
  const dSocial = Math.abs(a.social_deprivation - b.social_deprivation);
  const dInfo = Math.abs(a.info_hunger - b.info_hunger);
  const dPain = Math.abs(a.pain - b.pain);
  const avgDiff = (dValence + dArousal + dStress + dSocial + dInfo + dPain) / 6;
  return clamp(1 - avgDiff, 0, 1);
}

export function scoreMemory(
  mem: MemoryItem,
  queryTokens: Set<string>,
  currentAffect: AffectSnapshot,
  nowT: number,
): number {
  const kw = keywordScore(queryTokens, mem);
  const rec = recencyScore(mem, nowT);
  const imp = clamp(mem.importance, 0, 1);
  const aff = affectResonance(mem.affect, currentAffect);
  return 0.35 * kw + 0.25 * rec + 0.25 * imp + 0.15 * aff;
}

export interface RecallOptions {
  queryText: string;
  affect: AffectSnapshot;
  nowT: number;
  limit: number;
}

export interface RecallResult {
  recalled: MemoryItem[];
  /** Updated full memory array with `last_recalled_t` and `recall_count` bumped for recalled items. */
  updated: MemoryItem[];
  /** Resident-facing prose lines (each prefixed with `memory:<id>`). */
  lines: string[];
}

export function recallMemories(memories: MemoryItem[], opts: RecallOptions): RecallResult {
  if (memories.length === 0 || opts.limit <= 0) {
    return { recalled: [], updated: memories, lines: [] };
  }
  const queryTokens = tokenize(opts.queryText);
  // Faded memories are out of recall unless the cue is strong; a recalled one is revived (soft fade, decision 52).
  const scored = memories
    .filter((m) => !isFaded(m) || keywordScore(queryTokens, m) >= REVIVE_CUE)
    .map((m) => ({ m, score: scoreMemory(m, queryTokens, opts.affect, opts.nowT) }));
  scored.sort((a, b) => b.score - a.score || b.m.id - a.m.id);
  const picked = scored.slice(0, opts.limit).map((x) => x.m);
  const pickedIds = new Set(picked.map((m) => m.id));
  const updated = memories.map((m) => (pickedIds.has(m.id) ? revisit(m, opts.nowT) : m));
  const recalled = updated.filter((m) => pickedIds.has(m.id));
  // Preserve ranked order
  const byId = new Map(recalled.map((m) => [m.id, m]));
  const ordered = picked.map((m) => byId.get(m.id)!);
  const lines = ordered.map((m) => `memory:${m.id} ${m.text}`);
  return { recalled: ordered, updated, lines };
}

/** A revisit (recall or dream) bumps the curve, and revives a faded memory. */
export function revisit(m: MemoryItem, nowT: number): MemoryItem {
  const next: MemoryItem = {
    ...m,
    last_recalled_t: nowT,
    recall_count: m.recall_count + 1,
    faded_at: null,
  };
  next.strength = strengthOf(next, nowT);
  return next;
}

export interface NewMemoryDraft {
  id: number;
  created_t: number;
  kind: MemoryKind;
  text: string;
  source_url?: string | null;
  importance: number;
  topic?: string | null;
  affect: AffectSnapshot;
  origin_ids?: number[];
}

export function makeMemory(d: NewMemoryDraft): MemoryItem {
  const clean = d.text.replace(/\s+/g, " ").trim().slice(0, MAX_MEMORY_TEXT);
  return {
    id: d.id,
    created_t: d.created_t,
    kind: d.kind,
    text: clean,
    source_url: d.source_url ?? null,
    importance: clamp(d.importance, 0, 1),
    topic: d.topic ?? null,
    affect: d.affect,
    last_recalled_t: null,
    recall_count: 0,
    strength: 1,
    faded_at: null,
    ...(d.origin_ids && d.origin_ids.length > 0 ? { origin_ids: d.origin_ids } : {}),
  };
}

const retentionOf = (m: MemoryItem, nowT: number): number =>
  0.45 * clamp(m.importance, 0, 1) +
  0.35 * strengthOf(m, nowT) +
  0.2 * Math.min(1, m.recall_count / 5);

/**
 * Soft forgetting (decision 52). Nothing is deleted from the database: a memory whose strength falls below
 * FADE_THRESHOLD gets `faded_at`, and when more than `cap` stay active the lowest-retention ones fade too.
 * Only the in-blob working set is bounded (FADED_KEEP): the oldest-faded leave the blob, their rows stay stored.
 */
export function pruneMemories(
  memories: MemoryItem[],
  nowT: number,
  cap: number = MEMORY_CAP,
): MemoryItem[] {
  let out = memories.map((m) => {
    const strength = strengthOf(m, nowT);
    if (isFaded(m)) return m.strength === strength ? m : { ...m, strength };
    return strength < FADE_THRESHOLD ? { ...m, strength, faded_at: nowT } : { ...m, strength };
  });
  const active = out.filter((m) => !isFaded(m));
  if (active.length > cap) {
    const ranked = [...active].sort(
      (a, b) => retentionOf(b, nowT) - retentionOf(a, nowT) || b.id - a.id,
    );
    const drop = new Set(ranked.slice(cap).map((m) => m.id));
    out = out.map((m) => (drop.has(m.id) ? { ...m, faded_at: nowT } : m));
  }
  const faded = out.filter(isFaded);
  if (faded.length > FADED_KEEP) {
    const gone = new Set(
      [...faded]
        .sort((a, b) => (b.faded_at ?? 0) - (a.faded_at ?? 0) || b.id - a.id)
        .slice(FADED_KEEP)
        .map((m) => m.id),
    );
    out = out.filter((m) => !gone.has(m.id));
  }
  return out;
}

/** Ids that newly faded between two states (for the lab log). */
export function newlyFaded(before: MemoryItem[], after: MemoryItem[]): number[] {
  const was = new Set(before.filter(isFaded).map((m) => m.id));
  return after.filter((m) => isFaded(m) && !was.has(m.id)).map((m) => m.id);
}

export const DREAM_RECENT = 3;
export const DREAM_OLD = 2;

/**
 * Dream material: 2-3 recent memories mixed with 1-2 older or faded ones. Dreams are never material (a dream
 * is not a fact). The pick among the older pool is deterministic (hash of id and time), no RNG.
 */
export function pickDreamMaterial(
  memories: MemoryItem[],
  nowT: number,
): { recent: MemoryItem[]; old: MemoryItem[] } {
  const pool = memories.filter((m) => m.kind !== "dream");
  const byNew = [...pool]
    .filter((m) => !isFaded(m))
    .sort((a, b) => b.created_t - a.created_t || b.id - a.id);
  const nRecent = Math.min(byNew.length, DREAM_RECENT);
  const recent = byNew.slice(0, nRecent);
  const taken = new Set(recent.map((m) => m.id));
  const older = pool.filter((m) => !taken.has(m.id));
  const h = (m: MemoryItem) =>
    Math.abs(Math.imul(m.id * 2654435761 + Math.floor(nowT), 0x9e3779b1)) >>> 0;
  // faded memories first (that is what dreaming brings back), then the weakest of the rest
  older.sort(
    (a, b) =>
      Number(isFaded(b)) - Number(isFaded(a)) ||
      (isFaded(a) && isFaded(b) ? h(a) - h(b) : strengthOf(a, nowT) - strengthOf(b, nowT)) ||
      a.id - b.id,
  );
  const nOld = recent.length >= DREAM_RECENT ? DREAM_OLD - 1 : DREAM_OLD;
  return { recent, old: older.slice(0, Math.max(1, nOld)).slice(0, older.length) };
}

/** Formats a MemoryItem for the `memories` table in `tick_commit`. */
export function toMemoryRow(
  mem: MemoryItem,
  bodySnapshot: Record<string, unknown>,
  appraisal: Record<string, unknown> | null = null,
): Record<string, unknown> {
  return {
    kind: mem.kind,
    text: mem.text,
    source_url: mem.source_url ?? null,
    importance: mem.importance,
    topic: mem.topic ?? null,
    appraisal,
    body_snapshot: { affect: mem.affect, ...bodySnapshot },
  };
}
