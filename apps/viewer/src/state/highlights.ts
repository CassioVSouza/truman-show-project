// Highlights scoring (decision 55): a fixed code rule over already-public log entries.
// Pure and deterministic: no I/O, no LLM. It only reads public fields (kind, ts, action type,
// station, item, url host) and never touches hidden state (no emotions, bars or numbers).
import type { LogEntry } from "@truman/contracts";

export type HighlightType =
  | "first_action"
  | "first_place"
  | "craft"
  | "repair"
  | "note"
  | "map"
  | "draft"
  | "build"
  | "garden"
  | "tool_broke"
  | "memory_faded"
  | "memory_revived"
  | "dream"
  | "reading"
  | "search"
  | "journal"
  | "discovery";

export interface Highlight {
  logId: number;
  ts: string;
  type: HighlightType;
  /** Action type, station id or item name used to fill the sentence. */
  subject: string | null;
  score: number;
}

export const HIGHLIGHT_CONFIG = {
  maxShown: 8,
  /** Candidates considered before ranking: the newest maxShown * poolFactor. */
  poolFactor: 3,
  minScore: 2,
  hourMs: 3_600_000,
  /** Routine survival actions that never count as a "first" or a highlight. */
  routineActions: ["eat", "drink", "rest", "think", "tend_fire", "look_at"] as readonly string[],
  /** Actions that have their own highlight types or log kinds. */
  handledElsewhere: [
    "move_to",
    "web_search",
    "read_page",
    "write_journal",
    "craft",
    "repair",
    "build",
    "plant",
    "tend_plot",
    "write_note",
    "draw_map",
    "write_unsent",
  ] as readonly string[],
  score: {
    first_action: 3,
    first_place: 3,
    craft: 3,
    repair: 3,
    note: 2,
    map: 3,
    draft: 3,
    build: 4,
    garden: 3,
    tool_broke: 3,
    memory_faded: 2,
    memory_revived: 3,
    dream: 3,
    reading: 3,
    search: 2,
    journal: 2,
    discovery: 2,
  } satisfies Record<HighlightType, number>,
  /** Bonus when the subject was never seen before in the loaded log. */
  firstBonus: 1,
  /** Minimum hours between two highlights with the same key (Infinity = only the first ever). */
  cooldownHours: {
    first_action: Infinity,
    first_place: Infinity,
    reading: Infinity, // keyed by site: only a new site counts
    craft: 6, // keyed by item
    repair: 6,
    note: 3,
    map: 3,
    draft: 3,
    build: 3,
    garden: 6,
    tool_broke: 6,
    memory_faded: 6,
    memory_revived: 6,
    dream: 0,
    search: 3,
    journal: 3,
    discovery: 3,
  } satisfies Record<HighlightType, number>,
  /** Rolling cache size of merged entries. */
  cacheCap: 400,
} as const;

interface Candidate {
  type: HighlightType;
  subject: string | null;
  key: string;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Maps one public log entry to a highlight candidate, or null when it is routine or irrelevant. */
function classify(entry: LogEntry): Candidate | null {
  const data = entry.data;
  switch (entry.kind) {
    case "action": {
      const action = asRecord(data["action"]);
      const type = str(action?.["type"]);
      if (!action || !type) return null;
      if (HIGHLIGHT_CONFIG.routineActions.includes(type)) return null;
      if (type === "move_to") {
        const station = str(action["station"]);
        return station ? { type: "first_place", subject: station, key: `place:${station}` } : null;
      }
      if (type === "web_search") return { type: "search", subject: null, key: "search" };
      if (type === "read_page") {
        const host = hostOf(str(action["url"]));
        return host ? { type: "reading", subject: null, key: `site:${host}` } : null;
      }
      if (HIGHLIGHT_CONFIG.handledElsewhere.includes(type)) return null;
      return { type: "first_action", subject: type, key: `action:${type}` };
    }
    case "craft":
    case "repair": {
      const item = str(data["item"]);
      return { type: entry.kind, subject: item, key: `${entry.kind}:${item ?? ""}` };
    }
    case "note":
    case "map":
    case "draft":
      return { type: entry.kind, subject: null, key: entry.kind };
    case "build": {
      const what = str(data["item"]) ?? str(data["structure"]);
      return { type: "build", subject: what, key: `build:${what ?? ""}` };
    }
    case "garden":
      return { type: "garden", subject: null, key: "garden" };
    case "break": {
      const item = str(data["item"]);
      return { type: "tool_broke", subject: item, key: `break:${item ?? ""}` };
    }
    case "memory_fade": {
      const type = data["revived"] === true ? "memory_revived" : "memory_faded";
      return { type, subject: null, key: type };
    }
    case "dream":
      return { type: "dream", subject: null, key: "dream" };
    case "journal":
      return { type: "journal", subject: null, key: "journal" };
    case "discovery":
      return { type: "discovery", subject: null, key: "discovery" };
    default:
      return null; // thoughts, eating, sleeping, sensations, lab entries and the rest are never highlights
  }
}

/**
 * Scores public log entries and returns the notable moments, newest first.
 * Entries may arrive in any order; hidden and lab entries are ignored.
 */
export function selectHighlights(
  entries: readonly LogEntry[],
  maxShown: number = HIGHLIGHT_CONFIG.maxShown,
): Highlight[] {
  const chronological = entries
    .filter((e) => !e.hidden && e.category === "life")
    .slice()
    .sort((a, b) => a.id - b.id);

  const lastShownAt = new Map<string, number>();
  const accepted: Highlight[] = [];
  for (const entry of chronological) {
    const cand = classify(entry);
    if (!cand) continue;
    const at = Date.parse(entry.ts);
    if (!Number.isFinite(at)) continue;
    const prev = lastShownAt.get(cand.key);
    const cooldown = HIGHLIGHT_CONFIG.cooldownHours[cand.type] * HIGHLIGHT_CONFIG.hourMs;
    if (prev !== undefined && at - prev < cooldown) continue; // repeat: suppressed
    lastShownAt.set(cand.key, at);
    const score =
      HIGHLIGHT_CONFIG.score[cand.type] + (prev === undefined ? HIGHLIGHT_CONFIG.firstBonus : 0);
    if (score < HIGHLIGHT_CONFIG.minScore) continue;
    accepted.push({ logId: entry.id, ts: entry.ts, type: cand.type, subject: cand.subject, score });
  }

  const newest = accepted.slice().reverse();
  const pool = newest.slice(0, maxShown * HIGHLIGHT_CONFIG.poolFactor);
  // Prefer higher scores inside the pool, then restore newest-first order for display.
  return pool
    .map((h, i) => ({ h, i }))
    .sort((a, b) => b.h.score - a.h.score || a.i - b.i)
    .slice(0, maxShown)
    .sort((a, b) => a.i - b.i)
    .map((c) => c.h);
}

/** Merges fetched entries into a rolling cache by id, keeping the newest `cap`. */
export function mergeEntries(
  cache: readonly LogEntry[],
  fresh: readonly LogEntry[],
  cap: number = HIGHLIGHT_CONFIG.cacheCap,
): LogEntry[] {
  const byId = new Map<number, LogEntry>();
  for (const e of cache) byId.set(e.id, e);
  for (const e of fresh) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => b.id - a.id).slice(0, cap);
}
