// Mind map (decision 62): a fixed code rule over already-public life-category log entries.
// Pure and deterministic: no I/O, no LLM. It reads only the Resident's own written text and the
// structural fields caused_by / origin_ids; it never touches hidden state (bars, drives, emotions)
// and ignores lab entries, hidden entries and every kind that is not a mind kind.
import type { LogEntry } from "@truman/contracts";

export type MindKind = "belief" | "lesson" | "question" | "idea" | "goal" | "thought";
export type MindEdgeType = "caused_by" | "origin" | "shared_words";

export const MIND_KINDS: readonly MindKind[] = [
  "thought",
  "idea",
  "question",
  "goal",
  "belief",
  "lesson",
];

export const MIND_CONFIG = {
  /** Rendering cap for performance only; the newest/most-reinforced nodes win. */
  maxNodes: 60,
  /** Recent thoughts that feed in. */
  maxThoughts: 8,
  minWordLength: 4,
  /** Words two entries must share to be linked. */
  minSharedWords: 2,
  /** Shared-word links kept per node (strongest first) to avoid a hairball. */
  maxSharedPerNode: 2,
  /** Lowest emphasis for a live node. */
  minWeight: 0.35,
} as const;

export interface MindNode {
  id: number;
  kind: MindKind;
  text: string;
  ts: string;
  /** 0..1: how much to emphasise (newest, reinforced). */
  weight: number;
  /** Faded or superseded: drawn dimmed. */
  dimmed: boolean;
  /** Number of links to other nodes. */
  links: number;
}

export interface MindEdge {
  from: number;
  to: number;
  type: MindEdgeType;
}

export interface MindGraph {
  nodes: MindNode[];
  edges: MindEdge[];
}

const STOP = new Set([
  "that",
  "this",
  "with",
  "from",
  "have",
  "been",
  "will",
  "would",
  "could",
  "should",
  "there",
  "their",
  "them",
  "then",
  "than",
  "when",
  "what",
  "which",
  "while",
  "about",
  "into",
  "over",
  "more",
  "some",
  "just",
  "like",
  "does",
  "very",
  "also",
  "because",
  "your",
  "they",
  "were",
  "para",
  "como",
  "mais",
  "uma",
  "umas",
  "uns",
  "com",
  "que",
  "por",
  "quando",
  "isso",
  "essa",
  "esse",
  "tem",
  "foi",
  "pelo",
  "pela",
  "esta",
]);

function isMindKind(k: string): k is MindKind {
  return (MIND_KINDS as readonly string[]).includes(k);
}

export function wordsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (w.length >= MIND_CONFIG.minWordLength && !STOP.has(w)) out.add(w);
  }
  return out;
}

function numArray(v: unknown): number[] {
  return Array.isArray(v) ? v.filter((x): x is number => typeof x === "number") : [];
}

function isDimmed(e: LogEntry): boolean {
  const d = e.data;
  if (d["superseded_by"] != null && d["superseded_by"] !== false) return true;
  if (d["faded_at"] != null && d["faded_at"] !== false) return true;
  const status = typeof d["status"] === "string" ? d["status"] : "";
  return status === "superseded" || status === "faded";
}

/** True for public, visible, life-category entries of a mind kind. */
export function isMindEntry(e: LogEntry): boolean {
  return !e.hidden && e.category === "life" && isMindKind(e.kind) && e.text.trim().length > 0;
}

export function buildMindGraph(entries: readonly LogEntry[]): MindGraph {
  const pool = new Map<number, LogEntry>();
  for (const e of entries) if (isMindEntry(e)) pool.set(e.id, e);

  // Only the newest few thoughts: they are context feeding in, not the mind itself.
  const thoughts = [...pool.values()]
    .filter((e) => e.kind === "thought")
    .sort((a, b) => b.id - a.id);
  for (const e of thoughts.slice(MIND_CONFIG.maxThoughts)) pool.delete(e.id);

  const all = [...pool.values()].sort((a, b) => a.id - b.id);
  const byId = new Map(all.map((e) => [e.id, e]));
  const byMemory = new Map<number, number>();
  for (const e of all) {
    const m = e.data["memory_id"];
    if (typeof m === "number") byMemory.set(m, e.id);
  }

  const edges: MindEdge[] = [];
  const seen = new Set<string>();
  const addEdge = (a: number, b: number, type: MindEdgeType): boolean => {
    if (a === b) return false;
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (seen.has(key)) return false;
    seen.add(key);
    edges.push({ from: a, to: b, type });
    return true;
  };

  for (const e of all) {
    if (e.caused_by !== null && byId.has(e.caused_by)) addEdge(e.caused_by, e.id, "caused_by");
    // origin_ids are memory ids; they link only to nodes that carry that memory id.
    for (const o of numArray(e.data["origin_ids"])) {
      const target = byMemory.get(o);
      if (target !== undefined) addEdge(target, e.id, "origin");
    }
  }

  const words = new Map(all.map((e) => [e.id, wordsOf(e.text)]));
  const candidates: Array<{ a: number; b: number; shared: number }> = [];
  for (let i = 0; i < all.length; i++) {
    const wa = words.get(all[i]!.id)!;
    for (let j = i + 1; j < all.length; j++) {
      const wb = words.get(all[j]!.id)!;
      let shared = 0;
      for (const w of wa) if (wb.has(w)) shared++;
      if (shared >= MIND_CONFIG.minSharedWords) {
        candidates.push({ a: all[i]!.id, b: all[j]!.id, shared });
      }
    }
  }
  candidates.sort((x, y) => y.shared - x.shared || y.b - x.b || y.a - x.a);
  const perNode = new Map<number, number>();
  for (const c of candidates) {
    if ((perNode.get(c.a) ?? 0) >= MIND_CONFIG.maxSharedPerNode) continue;
    if ((perNode.get(c.b) ?? 0) >= MIND_CONFIG.maxSharedPerNode) continue;
    if (addEdge(c.a, c.b, "shared_words")) {
      perNode.set(c.a, (perNode.get(c.a) ?? 0) + 1);
      perNode.set(c.b, (perNode.get(c.b) ?? 0) + 1);
    }
  }

  const links = new Map<number, number>();
  for (const ed of edges) {
    links.set(ed.from, (links.get(ed.from) ?? 0) + 1);
    links.set(ed.to, (links.get(ed.to) ?? 0) + 1);
  }

  // Score = recency + reinforcement; keep the best maxNodes (the cap is for performance only).
  const n = all.length;
  const scored = all.map((e, idx) => {
    const recency = n <= 1 ? 1 : idx / (n - 1);
    const l = links.get(e.id) ?? 0;
    const raw = 0.6 * recency + 0.4 * Math.min(1, l / 4);
    return { e, l, dimmed: isDimmed(e), raw };
  });
  const kept = [...scored]
    .sort((a, b) => b.raw - a.raw || b.e.id - a.e.id)
    .slice(0, MIND_CONFIG.maxNodes);
  const keptIds = new Set(kept.map((k) => k.e.id));

  const nodes: MindNode[] = kept
    .sort((a, b) => a.e.id - b.e.id)
    .map(({ e, l, dimmed, raw }) => ({
      id: e.id,
      kind: e.kind as MindKind,
      text: e.text.trim(),
      ts: e.ts,
      weight: dimmed
        ? MIND_CONFIG.minWeight * 0.6
        : MIND_CONFIG.minWeight + (1 - MIND_CONFIG.minWeight) * raw,
      dimmed,
      links: l,
    }));

  return { nodes, edges: edges.filter((ed) => keptIds.has(ed.from) && keptIds.has(ed.to)) };
}
