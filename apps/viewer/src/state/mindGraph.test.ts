import type { LogEntry } from "@truman/contracts";
import { describe, expect, it } from "vitest";
import { DEMO_LOG_ENTRIES } from "../api/demoData";
import { buildMindGraph, MIND_CONFIG } from "./mindGraph";

let n = 1000;
function entry(kind: string, text: string, extra: Partial<LogEntry> = {}): LogEntry {
  const id = n++;
  return {
    id,
    ts: new Date(Date.UTC(2026, 2, 1, 0, id % 3000)).toISOString(),
    tick_id: 1,
    kind: kind as LogEntry["kind"],
    category: "life",
    text,
    data: {},
    caused_by: null,
    lang: "en",
    hidden: false,
    ...extra,
  };
}

describe("mind graph", () => {
  it("excludes lab, hidden and non-mind entries", () => {
    const g = buildMindGraph([
      entry("belief", "visible belief about fire"),
      entry("belief", "lab belief", { category: "lab" }),
      entry("lesson", "hidden lesson", { hidden: true }),
      entry("emotion_label", "fear"),
      entry("appraisal", "threat"),
      entry("organism_sample", "sample"),
      entry("action", "did something"),
      entry("physiology", "hr 70"),
    ]);
    expect(g.nodes.map((x) => x.text)).toEqual(["visible belief about fire"]);
  });

  it("links by caused_by, origin memory ids and shared words", () => {
    const a = entry("question", "Does the river pass beneath the thorn edge?");
    const b = entry("idea", "Follow the river to the thorn edge", { caused_by: a.id });
    const c = entry("belief", "Dry pine twigs catch fire faster", { data: { memory_id: 7 } });
    const d = entry("lesson", "Unrelated words entirely", { data: { origin_ids: [7] } });
    const e = entry("goal", "Gather pine twigs; catch fire faster before dusk");
    const types = buildMindGraph([a, b, c, d, e]).edges.map((x) => x.type);
    expect(types).toContain("caused_by");
    expect(types).toContain("origin");
    expect(types).toContain("shared_words");
  });

  it("dims superseded entries and emphasises newer ones", () => {
    const old = entry("belief", "old belief", { data: { superseded_by: 5 } });
    const mid = entry("belief", "middle belief");
    const fresh = entry("belief", "fresh belief");
    const g = buildMindGraph([old, mid, fresh]);
    const node = (id: number) => g.nodes.find((x) => x.id === id)!;
    expect(node(old.id).dimmed).toBe(true);
    expect(node(fresh.id).weight).toBeGreaterThan(node(mid.id).weight);
    expect(node(old.id).weight).toBeLessThan(node(mid.id).weight);
  });

  it("caps nodes and recent thoughts", () => {
    const many = Array.from({ length: 120 }, (_, i) => entry("idea", `idea number ${i}`));
    expect(buildMindGraph(many).nodes.length).toBeLessThanOrEqual(MIND_CONFIG.maxNodes);
    const th = Array.from({ length: 20 }, (_, i) => entry("thought", `thought ${i}`));
    expect(buildMindGraph(th).nodes.length).toBe(MIND_CONFIG.maxThoughts);
  });

  it("builds from demo data without lab entries", () => {
    const g = buildMindGraph(DEMO_LOG_ENTRIES);
    expect(g.nodes.length).toBeGreaterThan(0);
    const lab = new Set(DEMO_LOG_ENTRIES.filter((e) => e.category === "lab").map((e) => e.id));
    for (const node of g.nodes) expect(lab.has(node.id)).toBe(false);
  });
});
