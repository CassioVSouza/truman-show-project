// Decision 66: hidden habits wired into the worker. Saved-state blob only; prompts carry at most one vague urge.
import { describe, expect, test } from "vitest";
import { habitUrge, observeAction } from "@truman/organism";
import { genesis, readMind } from "./state";
import { habitCtx, habitKey, senseNow } from "./senses";
import { SimDb, makeAgent, simulate } from "./testkit";

const born = Date.parse("2026-03-01T06:30:00Z");

describe("habits state", () => {
  test("old blob without habits migrates to empty", () => {
    const g = genesis(7, born) as unknown as Record<string, unknown>;
    delete g["habits"];
    const m = readMind({ mind: g })!;
    expect(m.habits).toEqual({ habits: [], next_id: 1 });
  });
  test("keys are coarse, never free text", () => {
    expect(habitKey({ type: "web_search", query: "secret words" } as never)).toBe("web_search");
    expect(habitKey({ type: "move_to", station: "Bed" } as never)).toBe("move_to:bed");
  });
});

describe("habits in the pipeline", () => {
  const run = async () => {
    const db = new SimDb();
    db.kv["mind"] = genesis(7, born);
    let agent!: ReturnType<typeof makeAgent>;
    await simulate({
      days: 1,
      db,
      providers: (d) => [(agent = makeAgent(d))],
    });
    return { db, agent };
  };
  test("actions are recorded, deterministically, and never reach the log or prompts", async () => {
    const a = await run();
    const b = await run();
    const ha = readMind(a.db.kv)!.habits!;
    expect(ha.habits.length).toBeGreaterThan(0);
    expect(JSON.stringify(ha)).toBe(JSON.stringify(readMind(b.db.kv)!.habits));
    const logs = JSON.stringify(a.db.payloads.map((p) => p.log_entries ?? []));
    expect(logs).not.toContain('"habits"');
    const prompts = a.agent.calls.map((c) => c.messages.map((m) => m.content).join("\n"));
    for (const p of prompts) expect(p).not.toMatch(/habit|times_seen|strength/i);
  });
  test("a strong habit adds exactly one vague sentence to the body lines", () => {
    const m = genesis(7, born);
    const ctx = habitCtx(m);
    let h = m.habits!;
    for (let i = 0; i < 40; i++) h = observeAction(h, "eat:apple", ctx, m.world.t + i * 30);
    const strong = { ...m, habits: h, world: { ...m.world, t: m.world.t + 40 * 30 } };
    const urge = habitUrge(h, habitCtx(strong), strong.world.t, strong.seed);
    expect(urge).toBeTruthy();
    const withH = senseNow({ ...strong, body: { ...strong.body, asleep: false } }).sensations;
    const without = senseNow({
      ...strong,
      habits: undefined,
      body: { ...strong.body, asleep: false },
    }).sensations;
    expect(withH.length).toBe(without.length + 1);
    expect(withH).toContain(urge!);
    expect(urge).not.toMatch(/apple|eat|\d/);
  });
});
