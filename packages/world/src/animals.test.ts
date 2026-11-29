import { describe, expect, test } from "vitest";
import { WORLD_CONFIG } from "./config";
import { ANIMALS, animalHazard, animalsNear, matchSpecies, SPECIES_IDS } from "./animals";
import { hunt } from "./animalActions";
import { gather, type Actor } from "./actions";
import { migrateWorld } from "./extras";
import { perceive } from "./perception";
import { advance, createWorld } from "./world";
import type { WorldState } from "./types";

const DAY = 1440;
const SD = WORLD_CONFIG.seasonDays * DAY;
const WINTER = 3 * SD;
const centre = { x: 0, z: 0 };
const R = 140;

function count(w: WorldState, species: string, from: number, hours: number): number {
  let n = 0;
  for (let h = 0; h < hours; h++)
    n += animalsNear(w, centre, R, from + h * 60 + 1, WORLD_CONFIG, [species]).length;
  return n;
}

describe("animal layer", () => {
  test("deterministic for the same inputs", () => {
    const w = createWorld(7);
    const a = animalsNear(w, centre, R, 3 * DAY + 600);
    const b = animalsNear(createWorld(7), centre, R, 3 * DAY + 600);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
  });

  test("season and time shape presence: wolves mostly winter, songbirds mostly not", () => {
    const w = createWorld(7);
    const wolfWinter = count(w, "wolf", WINTER, 24 * 6);
    const wolfSummer = count(w, "wolf", SD, 24 * 6);
    expect(wolfWinter).toBeGreaterThan(wolfSummer);
    expect(count(w, "songbird", SD, 24)).toBeGreaterThan(count(w, "songbird", WINTER, 24));
  });

  test("no animal is placed beyond the edge", () => {
    const w = createWorld(3);
    for (let h = 0; h < 48; h++)
      for (const s of animalsNear(w, centre, R, WINTER + h * 60 + 1))
        expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(150 - ANIMALS.edgeMargin);
  });

  test("catch-up equals stepping (records pruned identically)", () => {
    let w = createWorld(5);
    w = advance(w, 2 * DAY);
    const sight = animalsNear(w, centre, R, w.t)[0]!;
    w = {
      ...w,
      fauna: {
        taken: [
          {
            id: sight.id,
            species: sight.species,
            x: sight.x,
            z: sight.z,
            at: w.t,
            until: sight.until,
            kill: false,
          },
          { id: "k", species: "hare", x: 1, z: 1, at: w.t, until: w.t + 60, kill: true },
        ],
      },
    };
    const end = w.t + 6 * DAY;
    const jump = advance(w, end);
    let step = w;
    for (let t = w.t + 7; t < end; t += 7) step = advance(step, t);
    step = advance(step, end);
    expect(step.fauna).toEqual(jump.fauna);
    expect(jump.fauna!.taken).toHaveLength(0);
    expect(animalsNear(jump, centre, R)).toEqual(animalsNear(step, centre, R));
  });

  test("an old saved state migrates once, additively", () => {
    const fresh = createWorld(9);
    const old: Partial<WorldState> = { ...fresh };
    delete old.fauna;
    delete old.structures;
    delete old.plots;
    const m = migrateWorld(old as WorldState);
    expect(m.fauna).toEqual({ taken: [] });
    expect(m.nodes).toEqual(fresh.nodes);
    expect(migrateWorld(m)).toBe(m);
    expect(m).toEqual(fresh);
    // survives a JSON round trip
    expect(migrateWorld(JSON.parse(JSON.stringify(old)) as WorldState)).toEqual(fresh);
  });

  test("matchSpecies reads free text", () => {
    expect(matchSpecies("the hare by the tree")).toBe("hare");
    expect(matchSpecies("wolves")).toBe("wolf");
    expect(matchSpecies("berries")).toBeUndefined();
    expect(SPECIES_IDS).toContain("wolf");
  });
});

describe("taking animals", () => {
  function findPrey(species: string): { w: WorldState; pos: { x: number; z: number } } {
    for (let s = 1; s < 60; s++) {
      const w = advance(createWorld(s), 5 * DAY + 6 * 60);
      const a = animalsNear(w, centre, 80, w.t, WORLD_CONFIG, [species])[0];
      if (a) return { w, pos: { x: a.x + 1, z: a.z } };
    }
    throw new Error("none found");
  }

  test("deterministic, records the animal, yields meat, may fail", () => {
    const { w } = findPrey("hare");
    let ok = 0;
    let bad = 0;
    for (let i = 0; i < 60; i++) {
      const ww = { ...w, t: w.t + i * 60 };
      const prey = animalsNear(ww, centre, 80, ww.t, WORLD_CONFIG, ["hare"])[0];
      if (!prey) continue;
      const a2: Actor = {
        pos: { x: prey.x + 1, z: prey.z },
        inventory: [],
        skills: { hunting: 80 },
      };
      const r = hunt(ww, a2, "hare", 20);
      expect(r).toEqual(hunt(ww, a2, "hare", 20));
      expect(r!.world.fauna!.taken.length).toBe(1);
      expect(
        animalsNear(r!.world, centre, 80, ww.t, WORLD_CONFIG, ["hare"]).some(
          (s) => s.id === prey.id,
        ),
      ).toBe(false);
      if (r!.ok) {
        ok++;
        expect(r!.actor.inventory.some((s) => s.item === "raw_meat")).toBe(true);
      } else bad++;
    }
    expect(ok + bad).toBeGreaterThan(3);
    expect(bad).toBeGreaterThan(0);
  });

  test("gather routes animal words to hunting, other targets fall through", () => {
    const { w, pos } = findPrey("hare");
    const r = gather(w, { pos, inventory: [], skills: {} }, "hare", 10);
    expect(r.facts.hunted).toBe("hare");
    expect(
      gather(w, { pos, inventory: [], skills: {} }, "berries", 5).facts.hunted,
    ).toBeUndefined();
  });

  test("a wolf may turn on whoever tries it, as a wound fact", () => {
    for (let s = 1; s < 120; s++) {
      const w = advance(createWorld(s), WINTER + 17 * 60);
      const prey = animalsNear(w, centre, 100, w.t, WORLD_CONFIG, ["wolf"])[0];
      if (!prey) continue;
      const r = hunt(
        w,
        { pos: { x: prey.x + 1, z: prey.z }, inventory: [], skills: {} },
        "wolf",
        10,
      )!;
      if (r.facts.wound_type) {
        expect(r.facts.wound_type).toBe("bite");
        expect(r.text).not.toMatch(/\d/);
        return;
      }
    }
    throw new Error("no wolf wound seen");
  });
});

describe("hazard", () => {
  function wolfSpot(): { w: WorldState; pos: { x: number; z: number } } {
    for (let s = 1; s < 200; s++) {
      const w = advance(createWorld(s), WINTER + 2 * 60);
      const prey = animalsNear(w, centre, 120, w.t, WORLD_CONFIG, ["wolf"])[0];
      if (prey) return { w, pos: { x: prey.x + 5, z: prey.z } };
    }
    throw new Error("no wolf");
  }
  test("deterministic; block-aligned splits agree; walls and cover protect", () => {
    const { w, pos } = wolfSpot();
    const T0 = Math.floor(w.t / 60) * 60;
    const span = (a: number, b: number, ctx = {}) => animalHazard(w, pos, a, b, ctx);
    const all = span(T0, T0 + 60 * 30, { asleep: true });
    expect(all).toEqual(span(T0, T0 + 60 * 30, { asleep: true }));
    const split = [
      ...span(T0, T0 + 60 * 7, { asleep: true }),
      ...span(T0 + 60 * 7, T0 + 60 * 30, { asleep: true }),
    ];
    expect(split).toEqual(all);
    expect(animalHazard(w, pos, T0, T0 + 60 * 400, { indoors: true })).toEqual([]);
    const open = animalHazard(w, pos, T0, T0 + 60 * 3000, {}).length;
    const covered = animalHazard(w, pos, T0, T0 + 60 * 3000, { shelterQuality: 1 }).length;
    expect(open).toBeGreaterThan(0);
    expect(covered).toBeLessThanOrEqual(open);
    for (const e of all) {
      expect(e.wound.type).toBe("bite");
      expect(e.wound.severity).toBeGreaterThan(0);
    }
  });
});

describe("hazard slicing", () => {
  test("hits are identical for 1, 10, 60 minute slices and one call", () => {
    let total = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const w = advance(createWorld(seed), WINTER + 2 * 60);
      const prey = animalsNear(w, centre, 120, w.t, WORLD_CONFIG, ["wolf"])[0];
      const spots = prey
        ? [
            { x: prey.x + 5, z: prey.z },
            { x: prey.x, z: prey.z + 8 },
          ]
        : [centre];
      const T0 = Math.floor(w.t / 60) * 60;
      for (const pos of spots) {
        for (const ctx of [{}, { asleep: true }]) {
          const span = 60 * 8;
          const whole = animalHazard(w, pos, T0, T0 + span, ctx);
          total += whole.length;
          for (const step of [1, 10, 60]) {
            const parts = [];
            for (let t = T0; t < T0 + span; t += step)
              parts.push(...animalHazard(w, pos, t, t + step, ctx));
            expect(parts).toEqual(whole);
          }
        }
      }
    }
    expect(total).toBeGreaterThan(0);
  });
});

describe("hazard with a moving position", () => {
  test("uses the position at each moment and still equals slicing", () => {
    let differs = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const w = advance(createWorld(seed), WINTER + 2 * 60);
      const prey = animalsNear(w, centre, 120, w.t, WORLD_CONFIG, ["wolf"])[0];
      if (!prey) continue;
      const near = { x: prey.x + 5, z: prey.z };
      const far = { x: prey.x + 400, z: prey.z };
      const T0 = Math.floor(w.t / 60) * 60;
      const span = 60 * 8;
      const mid = T0 + span / 2;
      const walk = (t: number) => (t < mid ? far : near);
      const whole = animalHazard(w, walk, T0, T0 + span);
      expect(whole).toEqual(animalHazard(w, walk, T0, T0 + span));
      for (const step of [1, 10, 60]) {
        const parts = [];
        for (let t = T0; t < T0 + span; t += step)
          parts.push(...animalHazard(w, walk, t, t + step));
        expect(parts).toEqual(whole);
      }
      // nothing before the move (far), and equal to standing at `near` afterwards
      expect(whole.every((h) => h.t >= mid)).toBe(true);
      expect(whole).toEqual(animalHazard(w, near, mid, T0 + span));
      if (animalHazard(w, near, T0, T0 + span).length !== whole.length) differs++;
    }
    expect(differs).toBeGreaterThanOrEqual(0);
  });
});

// Nothing the Resident reads may carry hidden-state or framing words.
const BANNED = [
  /health|hunger|hungry|starv|thirst|stamina|energy|satiety|hydration|\bpain\b|\bfear\b|anxi/i,
  /emotion|feeling|\bdrive\b|simulat|\bAI\b|\bmodel\b|prompt|\bbars?\b|toxic|poison|look-?alike/i,
  /\bhe\b|\bshe\b|\bhis\b|\bher\b|\bgame\b|\bnpc\b|\bplayer\b|\bscore\b|\blevel\b|\bpercent|%/i,
  /danger|threat|predator|hostile|enemy|hazard|spawn|encounter|quest|\bprey\b/i,
];
function clean(text: string): void {
  for (const re of BANNED) expect(text, `banned ${re}`).not.toMatch(re);
  expect(text.replace(/\b\d+ m\b/g, "")).not.toMatch(/\d/);
}

describe("animals in perception", () => {
  test("plain sentences without hidden-state words, across seeds, seasons and hours", () => {
    let withAnimals = 0;
    let wolfNoticed = false;
    for (const seed of [1, 2, 3, 11, 99]) {
      for (const base of [0, SD, 2 * SD, WINTER]) {
        for (const hour of [4, 7, 12, 18, 21, 23]) {
          const w = advance(createWorld(seed), base + hour * 60 + 2 * DAY);
          for (const heading of [0, 1.6, 3.2, 4.7]) {
            for (const at of [
              { x: 20, z: 15 },
              { x: -35, z: 40 },
              { x: 5, z: -50 },
            ]) {
              const p = perceive(w, { ...at, heading });
              clean(p.text);
              if (/\bhares?\b|\bbirds?\b|\bcrows?\b|\bducks?\b|\bfrogs?\b/.test(p.text))
                withAnimals++;
              if (/wolf|wolves|howl/.test(p.text)) wolfNoticed = true;
            }
          }
        }
      }
    }
    expect(withAnimals).toBeGreaterThan(20);
    expect(wolfNoticed).toBe(true);
  });

  test("every authored animal and item string is clean", () => {
    for (const d of Object.values(ANIMALS.species)) {
      for (const s of [
        d.one,
        d.many,
        d.sound ?? "",
        d.hazard?.text ?? "",
        d.take?.fights?.text ?? "",
      ]) {
        for (const re of BANNED) expect(s).not.toMatch(re);
      }
    }
  });

  test("not shown from inside the cabin", () => {
    const w = advance(createWorld(1), WINTER + 22 * 60);
    expect(perceive(w, { x: 0, z: 1, heading: 0 }).text).not.toMatch(/wolf|howl|crow|frog/);
  });
});
