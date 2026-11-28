import { describe, expect, test } from "vitest";
import {
  affectResonance,
  keywordScore,
  makeMemory,
  FADE_THRESHOLD,
  pickDreamMaterial,
  pruneMemories,
  recallMemories,
  strengthOf,
  recencyScore,
  tokenize,
  type AffectSnapshot,
  type MemoryItem,
} from "./index";

const CALM: AffectSnapshot = {
  valence: 0.3,
  arousal: 0.2,
  stress_load: 0.1,
  social_deprivation: 0.2,
  info_hunger: 0.3,
  pain: 0,
};

const STRESSED: AffectSnapshot = {
  valence: -0.7,
  arousal: 0.9,
  stress_load: 0.85,
  social_deprivation: 0.6,
  info_hunger: 0.2,
  pain: 0.7,
};

function mem(overrides: Partial<MemoryItem> & { id: number; text: string }): MemoryItem {
  return {
    created_t: 0,
    kind: "experience",
    importance: 0.5,
    affect: CALM,
    last_recalled_t: null,
    recall_count: 0,
    ...overrides,
  };
}

describe("Memory v1", () => {
  test("tokenize strips stop words and lightly stems", () => {
    const t = tokenize("The rivers are flowing faster and the berries grew.");
    expect(t.has("river")).toBe(true);
    expect(t.has("flow")).toBe(true);
    expect(t.has("fast")).toBe(false); // "faster" stays "faster"
    expect(t.has("faster")).toBe(true);
    expect(t.has("the")).toBe(false);
    expect(t.has("and")).toBe(false);
  });

  test("keywordScore ranks matching topics higher than unrelated memories", () => {
    const q = tokenize("boil water from the river");
    const mRiver = mem({ id: 1, text: "I boiled river water over the hearth fire." });
    const mWood = mem({ id: 2, text: "I stacked dry firewood near the cabin door." });
    expect(keywordScore(q, mRiver)).toBeGreaterThan(keywordScore(q, mWood));
    expect(keywordScore(q, mWood)).toBe(0);
  });

  test("forgetting curve decays older memories slower when importance or recall_count is higher", () => {
    const nowT = 48 * 60; // 48 hours later
    const plain = mem({ id: 1, text: "plain", created_t: 0, importance: 0.2, recall_count: 0 });
    const important = mem({
      id: 2,
      text: "important",
      created_t: 0,
      importance: 0.9,
      recall_count: 0,
    });
    const rehearsed = mem({
      id: 3,
      text: "rehearsed",
      created_t: 0,
      importance: 0.2,
      recall_count: 6,
    });
    const fresh = mem({
      id: 4,
      text: "fresh",
      created_t: nowT - 30,
      importance: 0.2,
      recall_count: 0,
    });
    expect(recencyScore(important, nowT)).toBeGreaterThan(recencyScore(plain, nowT));
    expect(recencyScore(rehearsed, nowT)).toBeGreaterThan(recencyScore(plain, nowT));
    expect(recencyScore(fresh, nowT)).toBeGreaterThan(recencyScore(important, nowT));
  });

  test("affectResonance is 1 for identical state and lower for opposite state", () => {
    expect(affectResonance(CALM, CALM)).toBeCloseTo(1, 5);
    expect(affectResonance(CALM, STRESSED)).toBeLessThan(0.5);
  });

  test("recallMemories blends keyword, recency, importance, and affect, and bumps recall_count", () => {
    const memories = [
      mem({
        id: 1,
        text: "I burned my hand near the hearth.",
        created_t: 100,
        importance: 0.6,
        affect: STRESSED,
      }),
      mem({
        id: 2,
        text: "I watched calm clouds drift over the clearing.",
        created_t: 100,
        importance: 0.6,
        affect: CALM,
      }),
      mem({
        id: 3,
        text: "I found sweet berries near the forest edge.",
        created_t: 100,
        importance: 0.9,
        affect: CALM,
      }),
    ];
    // Under stress with a fire query, memory 1 should rank first.
    const r1 = recallMemories(memories, {
      queryText: "hearth fire hurts my hand",
      affect: STRESSED,
      nowT: 200,
      limit: 2,
    });
    expect(r1.recalled).toHaveLength(2);
    expect(r1.recalled[0]!.id).toBe(1);
    expect(r1.lines[0]).toMatch(/^memory:1 /);
    // Recall bumped count and timestamp on recalled items only
    const updated1 = r1.updated.find((m) => m.id === 1)!;
    const untouched = r1.updated.find((m) => !r1.recalled.some((x) => x.id === m.id))!;
    expect(updated1.recall_count).toBe(1);
    expect(updated1.last_recalled_t).toBe(200);
    expect(untouched.recall_count).toBe(0);
    expect(untouched.last_recalled_t).toBeNull();
  });

  test("pruneMemories fades the lowest-retention memories above the cap and never drops them", () => {
    const list: MemoryItem[] = [];
    for (let i = 1; i <= 10; i++) {
      list.push(
        makeMemory({
          id: i,
          created_t: i * 60,
          kind: "experience",
          text: `event ${i}`,
          importance: i <= 3 ? 0.95 : 0.1,
          affect: CALM,
        }),
      );
    }
    const kept = pruneMemories(list, 10 * 60, 5);
    expect(kept).toHaveLength(10);
    const active = new Set(kept.filter((m) => m.faded_at == null).map((m) => m.id));
    expect(active.size).toBe(5);
    for (const id of [1, 2, 3]) expect(active.has(id)).toBe(true);
  });

  const oldFaint = (over: Partial<MemoryItem> = {}) =>
    mem({
      id: 1,
      text: "I once crossed a frozen pond near the birches.",
      importance: 0.2,
      ...over,
    });

  test("a memory below the strength threshold fades; text and id stay", () => {
    const later = 60 * 24 * 40; // 40 world days
    expect(strengthOf(oldFaint(), later)).toBeLessThan(FADE_THRESHOLD);
    const [m] = pruneMemories([oldFaint()], later);
    expect(m!.faded_at).toBe(later);
    expect(m!.text).toContain("frozen pond");
  });

  test("a revisit bumps strength and keeps it from fading", () => {
    const t = 60 * 24 * 6;
    const fresh = oldFaint({ last_recalled_t: t - 60, recall_count: 2 });
    expect(strengthOf(fresh, t)).toBeGreaterThan(strengthOf(oldFaint(), t));
    expect(pruneMemories([fresh], t)[0]!.faded_at ?? null).toBeNull();
  });

  test("faded memories drop out of recall unless a strong cue returns them (then revived)", () => {
    const t = 60 * 24 * 40;
    const faded = pruneMemories([oldFaint()], t);
    const vague = recallMemories(faded, { queryText: "water", affect: CALM, nowT: t, limit: 3 });
    expect(vague.recalled).toHaveLength(0);
    expect(vague.updated[0]!.faded_at).not.toBeNull();
    const cue = recallMemories(faded, {
      queryText: "frozen pond birches",
      affect: CALM,
      nowT: t,
      limit: 3,
    });
    expect(cue.recalled.map((m) => m.id)).toEqual([1]);
    expect(cue.updated[0]!.faded_at).toBeNull();
    expect(cue.updated[0]!.recall_count).toBe(1);
    expect(strengthOf(cue.updated[0]!, t)).toBeGreaterThan(FADE_THRESHOLD);
  });

  test("old saved memories without the new fields behave as active and survive a replay", () => {
    const legacy = JSON.parse(
      JSON.stringify(mem({ id: 7, text: "I found a spring uphill.", importance: 0.6 })),
    ) as MemoryItem;
    expect("faded_at" in legacy).toBe(false);
    expect("strength" in legacy).toBe(false);
    const r = recallMemories([legacy], { queryText: "spring", affect: CALM, nowT: 100, limit: 2 });
    expect(r.recalled.map((m) => m.id)).toEqual([7]);
    const pruned = pruneMemories([legacy], 100);
    expect(pruned[0]!.faded_at ?? null).toBeNull();
    expect(pruned[0]!.id).toBe(7);
  });

  test("dream material mixes recent with older or faded memories and never uses dreams", () => {
    const list: MemoryItem[] = [];
    for (let i = 1; i <= 8; i++)
      list.push(mem({ id: i, text: `event ${i}`, created_t: i * 100, importance: 0.3 }));
    list.push(mem({ id: 9, kind: "dream", text: "In a dream: x", created_t: 5000 }));
    list[0] = { ...list[0]!, faded_at: 150 };
    const m = pickDreamMaterial(list, 6000);
    expect(m.recent.map((x) => x.id)).toEqual([8, 7, 6]);
    expect(m.old.length).toBeGreaterThanOrEqual(1);
    expect(m.old.length).toBeLessThanOrEqual(2);
    expect(m.old[0]!.id).toBe(1); // the faded one comes first
    expect([...m.recent, ...m.old].some((x) => x.kind === "dream")).toBe(false);
  });
});
