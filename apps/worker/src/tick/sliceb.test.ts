// Mind slice B (decisions 52/60): Resident-kept notes, drawn maps, unsent writing.
import { describe, expect, test } from "vitest";
import { addNote, recallNotes } from "../memory/notes";
import { noteWarnEntry } from "../prompts/noteWarn";
import { genesis, readMind } from "./state";
import { SimDb, simulate, makeAgent } from "./testkit";

const base = { thought: "Hm.", intent: "Keep it down.", expectation: "I can read it later." };

describe("notes module", () => {
  test("write, recall by overlap, revise keeps the old row but only the new one is current", () => {
    const notes = addNote([], 1, 10, {
      kind: "note",
      title: "river",
      text: "The river bends past the old pine.",
    });
    expect(notes.note.id).toBe(1);
    const second = addNote(notes.notes, notes.next_id, 20, {
      kind: "map",
      text: "cabin north of the pool",
    });
    const rev = addNote(second.notes, second.next_id, 30, {
      kind: "note",
      text: "The river bends twice past the old pine.",
      revises: 1,
    });
    expect(rev.notes).toHaveLength(3); // nothing deleted
    expect(rev.notes[0]!.superseded_by).toBe(3);
    expect(rev.note.revises).toBe(1);
    const r = recallNotes(rev.notes, {
      queryText: "I stand by the river and the pine",
      nowT: 40,
      limit: 5,
    });
    expect(r.ids).toContain(3);
    expect(r.ids).not.toContain(1); // superseded
    expect(r.lines.join("\n")).toContain("twice");
  });
  test("a bad revises id is ignored", () => {
    const a = addNote([], 1, 0, { kind: "note", text: "x", revises: 99 });
    expect(a.note.revises).toBeNull();
  });
});

describe("pipeline wiring", () => {
  test("notes, maps and unsent writing are logged public, kept in state, and shown back in the prompt", async () => {
    const db = new SimDb();
    db.kv["mind"] = genesis(7, Date.parse("2026-03-01T06:30:00Z"));
    const script: Record<string, unknown>[] = [
      { type: "write_note", title: "creek", text: "A creek runs behind the glade.", ...base },
      { type: "draw_map", text: "cabin -> glade -> creek", ...base },
      { type: "write_unsent", to: "anyone", text: "I do not know who reads this.", ...base },
      {
        type: "write_note",
        text: "A creek runs behind the glade, and it is cold.",
        revises: 1,
        ...base,
      },
    ];
    let i = 0;
    let agent!: ReturnType<typeof makeAgent>;
    await simulate({
      days: 0.15,
      db,
      providers: (d) => {
        agent = makeAgent(d, {
          policy: () => script[i++] ?? { type: "think", ...base },
        });
        return [agent];
      },
    });
    const logs = db.payloads.flatMap((p) => p.log_entries ?? []);
    const kinds = (k: string) => logs.filter((e) => e["kind"] === k);
    expect(kinds("note")).toHaveLength(2);
    expect(kinds("map")).toHaveLength(1);
    const drafts = kinds("draft");
    expect(drafts).toHaveLength(1);
    expect((drafts[0]!["data"] as { sent?: boolean }).sent).toBe(false);
    expect(drafts[0]!["hidden"]).toBeFalsy();
    const mind = readMind(db.kv)!;
    expect(mind.notes).toHaveLength(4);
    expect(mind.notes![0]!.superseded_by).toBe(4);
    // the later prompts show its own words back, in its own voice, with no hidden state
    const prompts = agent.calls
      .filter((c) => c.role === "resident")
      .map((c) => c.messages.map((m) => m.content).join("\n"));
    const last = prompts[prompts.length - 1]!;
    expect(last).toContain("My note 4");
    expect(last).toContain("My drawing 2");
    expect(last).not.toContain("My note 1");
  });
});

describe("hidden-word warning (decision 64)", () => {
  test("flags hidden names and bar readouts, ordinary notes pass, text is untouched", () => {
    const n = { id: 3, kind: "note", title: null, text: "my info_hunger is high, health: 85" };
    const copy = JSON.stringify(n);
    const w = noteWarnEntry(n);
    expect(w?.kind).toBe("system");
    expect(w?.data.note_id).toBe(3);
    const kinds = w!.data.matches.map((m) => m.kind);
    expect(kinds).toContain("hidden_name");
    expect(kinds).toContain("bar_or_number");
    expect(JSON.stringify(n)).toBe(copy);
    expect(
      noteWarnEntry({ id: 1, kind: "note", text: "The creek runs behind the glade." }),
    ).toBeNull();
    expect(
      noteWarnEntry({ id: 2, kind: "map", text: "x 0.93 y" }, ["0.93"])?.data.matches[0]!.kind,
    ).toBe("hidden_value");
  });
  test("never throws on odd input", () => {
    expect(() =>
      noteWarnEntry({ id: 1, kind: "note", text: undefined as unknown as string }),
    ).not.toThrow();
  });
  test("pipeline logs the warning, keeps the note and the prompt text verbatim", async () => {
    const db = new SimDb();
    db.kv["mind"] = genesis(7, Date.parse("2026-03-01T06:30:00Z"));
    const text = "my info_hunger is at 0.9 today";
    let i = 0;
    await simulate({
      days: 0.1,
      db,
      providers: (d) => [
        makeAgent(d, {
          policy: () =>
            i++ === 0 ? { type: "write_note", text, ...base } : { type: "think", ...base },
        }),
      ],
    });
    const logs = db.payloads.flatMap((p) => p.log_entries ?? []);
    const warn = logs.filter(
      (e) => (e["data"] as { warning?: string } | undefined)?.warning === "hidden_words_in_note",
    );
    expect(warn).toHaveLength(1);
    expect(warn[0]!["kind"]).toBe("system");
    expect(logs.find((e) => e["kind"] === "note")!["text"]).toBe(text);
    expect(readMind(db.kv)!.notes![0]!.text).toBe(text);
  });
});
