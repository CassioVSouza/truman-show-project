// Decision 66 (world slice C): animals in the tick pipeline. Hazard wounds, hunt wounds, skill credit,
// old-state migration, determinism, catch-up and the leak scan with animals present.
import { describe, expect, test } from "vitest";
import {
  WORLD_CONFIG,
  advance,
  animalHazard,
  animalsNear,
  createWorld,
  type WorldState,
} from "@truman/world";
import type { FakeProvider } from "../llm";
import { EMOTION_LABELS, FRAMING_WORDS, scanPrompt, strictHiddenNames } from "../prompts/leak-scan";
import { FAKE_SECRETS, hiddenKeyNames } from "../prompts/fixtures/hidden";
import { executeAction, idleFor } from "./engine";
import { animalStep, drainAnimalEvents, woundFromFacts } from "./animals";
import { senseNow } from "./senses";
import { genesis, readMind, type MindState } from "./state";
import { SimDb, makeAgent, simulate } from "./testkit";

const born = Date.parse("2026-03-01T06:30:00Z");
const DAY = 1440;
const WINTER = 3 * WORLD_CONFIG.seasonDays * DAY;
const rules = {
  hiddenNames: strictHiddenNames(hiddenKeyNames()),
  secrets: Object.values(FAKE_SECRETS),
  framingWords: FRAMING_WORDS,
  emotionLabels: EMOTION_LABELS,
};

/** A mind standing where a wolf is, in winter, with a span that really produces a bite. */
function stage(): { m: MindState; from: number; to: number; w: WorldState } {
  for (let seed = 1; seed < 40; seed++) {
    for (let d = 0; d < 6; d++) {
      const base = createWorld(seed);
      const from = WINTER + d * DAY + 20 * 60;
      const wolf = animalsNear(base, { x: 0, z: 0 }, 140, from + 1, WORLD_CONFIG, ["wolf"])[0];
      if (!wolf) continue;
      const g = genesis(seed, born);
      const w = advance({ ...g.world, seed } as WorldState, from);
      const m: MindState = {
        ...g,
        seed,
        world: w,
        body: { ...g.body, t: from },
        pos: { x: wolf.x, z: wolf.z, heading: 0 },
      };
      const to = from + 600;
      if (animalHazard(w, m.pos, from, to, { asleep: true }).length) return { m, from, to, w };
    }
  }
  throw new Error("no wolf bite scenario found");
}

describe("animal hazard in the tick", () => {
  test("a bite becomes a Wound, an event for the log, and one plain sentence for the Resident", () => {
    const { m, from, to, w } = stage();
    const r = animalStep(m, w, from, to, true, true);
    expect(r.mind.body.wounds.some((x) => x.type === "bite")).toBe(true);
    expect(r.mind.noticed!.length).toBeGreaterThan(0);
    expect(r.mind.animal_events!.length).toBe(r.mind.noticed!.length);
    const seen = senseNow({ ...r.mind, body: { ...r.mind.body, asleep: false } }).perception.join(
      " ",
    );
    expect(seen).toContain(r.texts[0]);
    expect(scanPrompt(seen, rules)).toEqual([]);
  });

  test("deterministic, and a long span equals the same span in hour-aligned pieces", () => {
    const { m, from, to, w } = stage();
    const a = animalStep(m, w, from, to, true, true);
    const b = animalStep(m, w, from, to, true, true);
    expect(JSON.stringify(a.mind.body.wounds)).toBe(JSON.stringify(b.mind.body.wounds));
    expect(a.texts).toEqual(b.texts);
    const mid = from + 300;
    const first = animalStep(m, w, from, mid, true, true);
    const second = animalStep(first.mind, w, mid, to, true, true);
    expect(second.mind.body.wounds.length).toBe(a.mind.body.wounds.length);
  });

  test("no hazard when no animal is near", () => {
    const { m, from, to, w } = stage();
    const far = { ...m, pos: { x: 9999, z: 9999, heading: 0 } };
    const r = animalStep(far, w, from, to, true, true);
    expect(r.mind.body.wounds.filter((x) => x.type === "bite").length).toBe(0);
  });

  test("catch-up through idleFor is deterministic and reaches the target time", () => {
    const { m, from } = stage();
    const a = idleFor(m, 600, true);
    const b = idleFor(m, 600, true);
    expect(JSON.stringify(a.mind.body.wounds)).toBe(JSON.stringify(b.mind.body.wounds));
    expect(a.mind.world.t).toBeGreaterThanOrEqual(from + 600 - 1e-6);
  });

  test("events are drained append-only: injury event and perception log row, then cleared", () => {
    const { m, from, to, w } = stage();
    const r = animalStep(m, w, from, to, true, true).mind;
    const logs: Record<string, unknown>[] = [];
    const evs: Record<string, unknown>[] = [];
    const out = drainAnimalEvents(
      r,
      { add: (e: Record<string, unknown>) => (logs.push(e), `ref${logs.length}`) } as never,
      { event: (e: Record<string, unknown>) => void evs.push(e) } as never,
    );
    expect(out.animal_events).toEqual([]);
    expect(evs.length).toBe(r.animal_events!.length);
    expect(evs.every((e) => e["kind"] === "injury")).toBe(true);
    expect(logs.every((l) => l["kind"] === "perception")).toBe(true);
  });
});

describe("hunt in the engine", () => {
  test("woundFromFacts reads only the three structured facts", () => {
    expect(
      woundFromFacts({ wound_type: "bite", wound_location: "left arm", wound_severity: 0.4 }),
    ).toEqual({ type: "bite", location: "left arm", severity: 0.4 });
    expect(woundFromFacts({ wound_type: "cut" })).toBeNull();
    expect(woundFromFacts({})).toBeNull();
  });

  test("hunting a wolf: wound goes through the body, hunting is practised", async () => {
    const tools = {
      webSearch: async () => ({ ok: false, text: "", bytes: 0 }),
      readPage: async () => ({ ok: false, text: "", bytes: 0 }),
    };
    const menu = new Set(["gather"]);
    let wounded = 0;
    let practised = 0;
    for (let seed = 1; seed < 30 && !(wounded && practised); seed++) {
      for (let d = 0; d < 5; d++) {
        const base = createWorld(seed);
        const from = WINTER + d * DAY + 20 * 60;
        const wolf = animalsNear(base, { x: 0, z: 0 }, 140, from + 1, WORLD_CONFIG, ["wolf"])[0];
        if (!wolf) continue;
        const g = genesis(seed, born);
        const w = advance({ ...g.world, seed } as WorldState, from);
        const m: MindState = {
          ...g,
          seed,
          world: w,
          body: { ...g.body, t: from },
          pos: { x: wolf.x + 1, z: wolf.z, heading: 0 },
        };
        const ex = await executeAction(
          m,
          { type: "gather", target: "wolf", thought: "t", intent: "i", expectation: "e" } as never,
          tools as never,
          { search: false, fetch: false, menu } as never,
        );
        if (ex.mind.body.wounds.some((x) => x.type === "bite")) wounded++;
        if ((ex.mind.skills["hunting"] ?? 0) > 0) practised++;
        if (wounded && practised) break;
      }
    }
    expect(wounded).toBeGreaterThan(0);
    expect(practised).toBeGreaterThan(0);
  });
});

describe("state", () => {
  test("an old blob without fauna gains an empty record; fauna persists across save and load", () => {
    const g = genesis(7, born);
    const old = JSON.parse(JSON.stringify(g)) as MindState;
    delete (old.world as { fauna?: unknown }).fauna;
    expect(readMind({ mind: old })!.world.fauna).toEqual({ taken: [] });
    const withFauna: MindState = {
      ...g,
      world: {
        ...g.world,
        fauna: { taken: [{ id: "x", species: "hare", x: 1, z: 2, at: 5, until: 600, kill: true }] },
      },
    };
    const back = readMind({ mind: JSON.parse(JSON.stringify(withFauna)) })!;
    expect(back.world.fauna).toEqual(withFauna.world.fauna);
  });

  test("the public payloads never carry fauna records", async () => {
    const db = new SimDb();
    const g = genesis(7, born);
    db.kv["mind"] = {
      ...g,
      world: {
        ...g.world,
        fauna: {
          taken: [
            { id: "zz-secret-id", species: "hare", x: 1, z: 2, at: 5, until: 600, kill: false },
          ],
        },
      },
    };
    await simulate({ days: 1, db, providers: (d) => [makeAgent(d)] });
    expect(JSON.stringify(db.payloads.map((p) => ({ ...p, kv: undefined })))).not.toContain(
      "zz-secret-id",
    );
  });
});

describe("leak test with animals present", () => {
  test("a winter run with the Resident near wolves sends no hidden state to any Resident prompt", async () => {
    const { m } = stage();
    const db = new SimDb();
    db.kv["mind"] = { ...m, clock_anchor_t: m.world.t };
    let agent: FakeProvider | undefined;
    await simulate({ days: 1, db, providers: (d) => [(agent = makeAgent(d))] });
    const resident = (agent?.calls ?? []).filter((c) => c.role === "resident");
    expect(resident.length).toBeGreaterThan(5);
    const bad = resident
      .map((c) => scanPrompt(`${c.system}\n${c.messages.map((x) => x.content).join("\n")}`, rules))
      .filter((l) => l.length);
    expect(bad.slice(0, 3)).toEqual([]);
  });
});
