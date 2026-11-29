import { describe, expect, test } from "vitest";
import {
  DEFAULT_HABIT_CONFIG as C,
  contextSimilarity,
  effectiveStrength,
  findLeaks,
  habitBias,
  habitContext,
  habitUrge,
  migrateHabits,
  newHabitState,
  observeAction,
  pickWithHabit,
} from "./index";

const ctx = habitContext(["river", "morning"]);
function rep(n: number, pattern = "drink", c = ctx, start = 0, step = 60) {
  let s = newHabitState();
  for (let i = 0; i < n; i++) s = observeAction(s, pattern, c, start + i * step);
  return s;
}

describe("habits", () => {
  test("no habits seeded; one sighting is below activation", () => {
    expect(newHabitState().habits).toEqual([]);
    expect(habitBias(rep(1), ctx, 0)).toEqual([]);
  });
  test("strengthens with repetition, diminishing, and records fields", () => {
    const a = rep(5);
    const b = rep(20);
    expect(b.habits[0]!.strength).toBeGreaterThan(a.habits[0]!.strength);
    expect(b.habits[0]!.strength).toBeLessThan(1);
    expect(b.habits[0]).toMatchObject({
      pattern: "drink",
      context: ctx,
      times_seen: 20,
      hidden: true,
    });
    expect(habitBias(b, ctx, 20 * 60)[0]!.pattern).toBe("drink");
  });
  test("decays without repetition", () => {
    const s = rep(20);
    const h = s.habits[0]!;
    const t0 = h.last_seen_t;
    expect(effectiveStrength(h, t0 + 30 * 1440)).toBeLessThan(effectiveStrength(h, t0) * 0.1);
    expect(habitBias(s, ctx, t0 + 60 * 1440)).toEqual([]);
  });
  test("too-soon repeats add no strength", () => {
    let s = observeAction(newHabitState(), "x", ctx, 0);
    const before = s.habits[0]!.strength;
    s = observeAction(s, "x", ctx, C.min_gap_min - 1);
    expect(s.habits[0]!.strength).toBe(before);
    expect(s.habits[0]!.times_seen).toBe(2);
  });
  test("context similarity gates the pull; any action may become a habit", () => {
    const s = rep(20, "write a poem about anything");
    const t = 20 * 60;
    expect(habitBias(s, habitContext(["river", "night"]), t).length).toBe(1);
    expect(habitBias(s, habitContext(["cave", "night"]), t)).toEqual([]);
    expect(contextSimilarity("a|b", "a|b")).toBe(1);
  });
  test("deterministic and pickWithHabit leans toward the habit", () => {
    const s = rep(30);
    const t = 30 * 60;
    expect(rep(30)).toEqual(s);
    const cand = ["drink", "walk", "sit", "look"];
    let n = 0;
    for (let i = 0; i < 400; i++) if (pickWithHabit(cand, s, ctx, t, 7, i) === "drink") n++;
    expect(n).toBeGreaterThan(400 * 0.25 * 1.5);
    expect(pickWithHabit(cand, s, ctx, t, 7, 3)).toBe(pickWithHabit(cand, s, ctx, t, 7, 3));
    expect(pickWithHabit([], s, ctx, t, 7, 0)).toBeNull();
  });
  test("habitUrge is silent when weak and leak-free when voiced", () => {
    expect(habitUrge(rep(2), ctx, 120, 1)).toBeNull();
    const s = rep(40, "drink");
    const seen = new Set<string>();
    for (let seed = 0; seed < 50; seed++)
      for (const t of [2400, 2600, 2800]) {
        const u = habitUrge(s, ctx, t, seed);
        expect(u).not.toBeNull();
        expect(findLeaks(u!)).toEqual([]);
        expect(u!).not.toMatch(/drink|habit|strength/i);
        seen.add(u!);
      }
    expect(seen.size).toBeGreaterThan(1);
  });
  test("migrateHabits is idempotent and tolerant of old blobs", () => {
    expect(migrateHabits(undefined)).toEqual(newHabitState());
    expect(migrateHabits("junk")).toEqual(newHabitState());
    const s = rep(3);
    const j = JSON.parse(JSON.stringify(s));
    expect(migrateHabits(j)).toEqual(s);
    expect(migrateHabits(migrateHabits(j))).toEqual(s);
    expect(migrateHabits({ habits: [{ bad: 1 }, ...s.habits], next_id: 0 }).next_id).toBe(
      s.next_id,
    );
  });
});
