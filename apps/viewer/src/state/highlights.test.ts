import type { LogEntry } from "@truman/contracts";
import { describe, expect, it } from "vitest";
import { mergeEntries, selectHighlights } from "./highlights";

let nextId = 1;
const BASE = Date.parse("2026-03-01T00:00:00Z");
/** `hour` is the time of the entry in hours from BASE. */
function entry(
  kind: string,
  data: Record<string, unknown>,
  hour = 0,
  extra: Partial<LogEntry> = {},
): LogEntry {
  const id = nextId++;
  return {
    id,
    ts: new Date(BASE + hour * 3_600_000).toISOString(),
    tick_id: 1,
    kind: kind as LogEntry["kind"],
    category: "life",
    text: "x",
    data,
    caused_by: null,
    lang: "en",
    hidden: false,
    ...extra,
  };
}
const act = (type: string, more: Record<string, unknown> = {}, hour = 0) =>
  entry("action", { action: { type, ...more } }, hour);

describe("selectHighlights", () => {
  it("excludes routine survival entries", () => {
    const out = selectHighlights([
      act("eat", { item: "berries" }),
      act("drink", { source: "river" }),
      act("rest", { hours: 4 }),
      act("think"),
      act("tend_fire"),
      entry("thought", {}),
      entry("sensation", {}),
      entry("organism_sample", {}, 0, { category: "lab" }),
    ]);
    expect(out).toEqual([]);
  });

  it("keeps a first time at something, then suppresses repeats", () => {
    const out = selectHighlights([act("fish", {}, 1), act("fish", {}, 5), act("fish", {}, 30)]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ type: "first_action", subject: "fish" });
  });

  it("shows a place only the first time", () => {
    const out = selectHighlights([
      act("move_to", { station: "river" }, 1),
      act("move_to", { station: "river" }, 2),
      act("move_to", { station: "spring" }, 3),
    ]);
    expect(out.map((h) => h.subject)).toEqual(["spring", "river"]);
  });

  it("covers crafting, breaking, memory fade and revival, dreams, journal, reading and searches", () => {
    const out = selectHighlights([
      entry("craft", { item: "cord" }),
      entry("break", { item: "knife" }),
      entry("memory_fade", { revived: false }),
      entry("memory_fade", { revived: true }),
      entry("dream", {}),
      entry("journal", {}),
      act("read_page", { url: "https://example.org/a" }),
      act("web_search", { query: "knots" }),
    ]);
    expect(new Set(out.map((h) => h.type))).toEqual(
      new Set([
        "craft",
        "tool_broke",
        "memory_faded",
        "memory_revived",
        "dream",
        "journal",
        "reading",
        "search",
      ]),
    );
  });

  it("covers notes, maps, unsent drafts, building and gardening", () => {
    const out = selectHighlights([
      entry("note", {}, 1),
      entry("map", {}, 2),
      entry("draft", { sent: false }, 3),
      entry("build", { structure: "lean_to" }, 4),
      entry("garden", {}, 5),
      act("write_note", {}, 6),
    ]);
    expect(new Set(out.map((h) => h.type))).toEqual(
      new Set(["note", "map", "draft", "build", "garden"]),
    );
    expect(out.find((h) => h.type === "build")?.subject).toBe("lean_to");
  });

  it("suppresses repeated reading of one site and searches inside the cooldown", () => {
    const out = selectHighlights([
      act("read_page", { url: "https://example.org/a" }, 1),
      act("read_page", { url: "https://www.example.org/b" }, 2),
      act("web_search", { query: "a" }, 3),
      act("web_search", { query: "b" }, 4),
      act("web_search", { query: "c" }, 8),
    ]);
    expect(out.filter((h) => h.type === "reading")).toHaveLength(1);
    expect(out.filter((h) => h.type === "search")).toHaveLength(2);
  });

  it("ignores hidden entries and returns newest first, capped", () => {
    const entries = [entry("dream", {}, 0, { hidden: true })];
    for (let i = 1; i <= 12; i++) entries.push(entry("dream", {}, i));
    const out = selectHighlights(entries, 5);
    expect(out).toHaveLength(5);
    const ids = out.map((h) => h.logId);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect(ids).not.toContain(entries[0]!.id);
  });

  it("never carries entry text into highlights", () => {
    const out = selectHighlights([entry("dream", {}, 0, { text: "I feel terrified, hunger 0.9" })]);
    expect(out).toHaveLength(1);
    expect(JSON.stringify(out)).not.toContain("terrified");
  });
});

describe("mergeEntries", () => {
  it("dedupes by id, sorts newest first and caps", () => {
    const a = entry("dream", {});
    const b = entry("dream", {});
    expect(mergeEntries([a], [a, b], 5).map((e) => e.id)).toEqual([b.id, a.id]);
    expect(mergeEntries([a, b], [], 1)).toHaveLength(1);
  });
});
