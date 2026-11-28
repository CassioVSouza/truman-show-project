import { describe, expect, it } from "vitest";
import {
  PATCH_NOTES,
  PATCH_NOTES_STORAGE_KEY,
  hasUnseenPatchNotes,
  latestPatchNoteId,
  markPatchNotesSeen,
  type PatchNoteEntry,
} from "./patchNotes";

function mockStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

const notes: PatchNoteEntry[] = [
  { id: "b", date: "2026-02-01", title: { en: "B", "pt-BR": "B" }, items: [] },
  { id: "a", date: "2026-01-01", title: { en: "A", "pt-BR": "A" }, items: [] },
];

describe("patch notes seen state", () => {
  it("is unseen on a first visit, seen after marking", () => {
    const s = mockStorage();
    expect(hasUnseenPatchNotes(s, notes)).toBe(true);
    markPatchNotesSeen(s, notes);
    expect(s.data.get(PATCH_NOTES_STORAGE_KEY)).toBe("b");
    expect(hasUnseenPatchNotes(s, notes)).toBe(false);
  });

  it("becomes unseen again when a newer note ships", () => {
    const s = mockStorage({ [PATCH_NOTES_STORAGE_KEY]: "a" });
    expect(hasUnseenPatchNotes(s, notes)).toBe(true);
  });

  it("survives missing or throwing storage", () => {
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(hasUnseenPatchNotes(null, notes)).toBe(true);
    expect(hasUnseenPatchNotes(throwing, notes)).toBe(true);
    expect(() => markPatchNotesSeen(throwing, notes)).not.toThrow();
    expect(() => markPatchNotesSeen(null, notes)).not.toThrow();
  });

  it("shows nothing when there are no notes", () => {
    expect(hasUnseenPatchNotes(mockStorage(), [])).toBe(false);
    expect(latestPatchNoteId([])).toBeNull();
  });
});

describe("shipped patch notes", () => {
  it("have unique ids, newest first, both languages and alt text for images", () => {
    const ids = PATCH_NOTES.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    const dates = PATCH_NOTES.map((n) => n.date);
    expect(dates).toEqual([...dates].sort().reverse());
    for (const n of PATCH_NOTES) {
      expect(n.title.en && n.title["pt-BR"]).toBeTruthy();
      expect(n.items.length).toBeGreaterThan(0);
      for (const i of n.items) expect(i.en && i["pt-BR"]).toBeTruthy();
      if (n.image) expect(n.image.alt.en && n.image.alt["pt-BR"]).toBeTruthy();
    }
  });
});
