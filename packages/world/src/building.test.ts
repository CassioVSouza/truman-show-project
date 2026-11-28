// Slice B (decisions 52, 53, 60): building, gardening, growth, persistence, migration, determinism.
import { describe, expect, test } from "vitest";
import { Action, LogKind } from "@truman/contracts";
import { gather, repair, type Actor } from "./actions";
import { BUILDING } from "./building";
import { build, harvestPlot, matchStructure, plant, tendPlot } from "./buildingActions";
import { decayStructures, growPlots, plotStage, structureShelter } from "./buildingState";
import { WORLD_CONFIG } from "./config";
import { migrateWorld } from "./extras";
import { invAdd, invCount, starterInventory } from "./items";
import { perceive } from "./perception";
import type { Inventory, Plot, Vec, WorldState } from "./types";
import { advance, createWorld, environmentAt, shelterAt } from "./world";

const DAY = 1440;
const HOUR = 60;
const give = (inv: Inventory, ...pairs: [string, number][]): Inventory =>
  pairs.reduce((acc, [item, qty]) => invAdd(acc, item, qty), inv);
const actor = (inv: Inventory, pos: Vec, gardening = 0): Actor => ({
  pos,
  inventory: inv,
  skills: { crafting: 0, gardening, foraging: 25 },
});
const LEAN = (): Inventory =>
  give(starterInventory(), ["firewood", 6], ["cordage", 2], ["bark", 4]);

/** An open spot where a plot can be planted in world `w`. */
function openSpot(w: WorldState, from = 0): Vec {
  for (let i = from; i < 400; i++) {
    const a = i * 2.399963;
    const r = 12 + (i % 23) * 1.7;
    const p = { x: Math.sin(a) * r, z: Math.cos(a) * r };
    const probe = plant(w, actor(give([], ["roots", 1]), p), "roots");
    if (probe.ok) return p;
  }
  throw new Error("no open spot");
}

describe("building", () => {
  test("a lean-to is raised from materials, tool wears, structure persists", () => {
    const w = createWorld(7);
    const p = openSpot(w);
    const r = build(w, actor(LEAN(), p), "a lean-to for the night");
    expect(r.ok).toBe(true);
    expect(r.world.structures).toHaveLength(1);
    expect(r.world.structures?.[0]).toMatchObject({ kind: "lean_to", integrity: 1 });
    expect(invCount(r.actor.inventory, "firewood")).toBe(0);
    expect(invCount(r.actor.inventory, "bark")).toBe(0);
    expect(r.facts.work).toBe("build");
    expect(r.minutes).toBeGreaterThan(BUILDING.structures.lean_to!.minutes);
    const knife = r.actor.inventory.find((s) => s.item === "knife");
    expect(knife?.condition).toBeLessThan(1);
    expect(w.structures).toEqual([]); // input untouched
  });

  test("discovered by trying: failures are plain, generic and number-free", () => {
    const w = createWorld(7);
    const p = openSpot(w);
    const texts = [
      build(w, actor(starterInventory(), p), "a palace of gold").text,
      build(w, actor(starterInventory(), p), "lean-to").text,
      build(w, actor(give(starterInventory(), ["firewood", 6]), p), "lean-to").text,
      build(w, actor(give([], ["firewood", 6], ["cordage", 2], ["bark", 4]), p), "lean-to").text,
    ];
    for (const t of texts) {
      expect(t).not.toMatch(/\d/);
      expect(t).not.toMatch(/firewood|bark|cordage|knife|windbreak|recipe/i);
    }
    expect(new Set(texts).size).toBe(4);
  });

  test("cannot build in the cabin, on a resource or on another structure", () => {
    const w = createWorld(7);
    const inv = give(starterInventory(), ["stone", 20]);
    expect(build(w, actor(inv, { x: 0, z: 0 }), "cairn").ok).toBe(false);
    const node = w.nodes[0] as Vec;
    expect(build(w, actor(inv, node), "cairn").ok).toBe(false);
    const p = openSpot(w);
    const first = build(w, actor(inv, p), "cairn");
    expect(first.ok).toBe(true);
    expect(build(first.world, actor(first.actor.inventory, p), "cairn").ok).toBe(false);
  });

  test("nothing is capped: many structures can stand", () => {
    let w = createWorld(7);
    let inv = give(starterInventory(), ["stone", 5 * 12]);
    for (let i = 0; i < 12; i++) {
      const p = openSpot(w, i * 7);
      const r = build(w, actor(inv, p), "cairn");
      expect(r.ok, `cairn ${i}`).toBe(true);
      w = r.world;
      inv = r.actor.inventory;
    }
    expect(w.structures).toHaveLength(12);
    expect(new Set(w.structures?.map((s) => s.id)).size).toBe(12);
  });

  test("a standing lean-to gives real cover that wears with weather and can be mended", () => {
    const w0 = createWorld(7);
    const p = openSpot(w0);
    const w = build(w0, actor(LEAN(), p), "lean-to").world;
    const sh = shelterAt(w, p);
    expect(sh.kind).toBe("canopy");
    expect(sh.quality).toBeCloseTo(BUILDING.structures.lean_to!.shelter!.quality);
    expect(environmentAt(w, p).shelter_quality).toBeGreaterThan(0);
    expect(shelterAt(w0, p).kind).toBe("open");
    expect(structureShelter(w, { x: p.x + 50, z: p.z })).toBe(0);
    const old = advance(w, w.t + 20 * DAY);
    const worn = old.structures?.[0]?.integrity ?? 1;
    expect(worn).toBeLessThan(1);
    expect(shelterAt(old, p).quality).toBeLessThan(sh.quality);
    const m = repair(old, actor(give(starterInventory(), ["bark", 4]), p), "the lean-to");
    expect(m.ok).toBe(true);
    expect(m.world.structures?.[0]?.integrity).toBeGreaterThan(worn);
    expect(m.text).not.toMatch(/\d/);
    expect(repair(w, actor(give(starterInventory(), ["bark", 4]), p), "lean-to").ok).toBe(false);
  });

  test("integrity floors at zero (a ruin is kept and shelters nothing)", () => {
    const w0 = createWorld(7);
    const p = openSpot(w0);
    const w = build(w0, actor(LEAN(), p), "lean-to").world;
    const gone = advance(w, w.t + 400 * DAY);
    expect(gone.structures).toHaveLength(1);
    expect(gone.structures?.[0]?.integrity).toBe(0);
    expect(shelterAt(gone, p).kind).toBe("open");
    expect(perceive(gone, { ...p, heading: 0 }).text).toMatch(/collapsed heap/);
  });

  test("matchStructure: longest word wins, nonsense matches nothing", () => {
    expect(matchStructure("a small lean-to")?.id).toBe("lean_to");
    expect(matchStructure("windbreak of reeds")?.id).toBe("windbreak");
    expect(matchStructure("a rocket")).toBeUndefined();
  });
});

describe("gardening", () => {
  const seeded = (pos: Vec, gardening = 0): Actor =>
    actor(
      give(starterInventory(), ["roots", 3], ["herbs", 2], ["nuts", 2], ["berries", 2]),
      pos,
      gardening,
    );

  test("plant, tend, grow, harvest", () => {
    const w0 = createWorld(11);
    const p = openSpot(w0);
    const planted = plant(w0, seeded(p), "roots");
    expect(planted.ok).toBe(true);
    expect(planted.world.plots).toHaveLength(1);
    expect(invCount(planted.actor.inventory, "roots")).toBe(2);
    let w = planted.world;
    const early = gather(w, seeded(p), "the garden");
    expect(early.ok).toBe(false);
    expect(early.text).toMatch(/ready to take/);
    let a = planted.actor;
    for (let d = 0; d < 30 && (w.plots?.[0]?.growth ?? 1) < 1; d++) {
      w = advance(w, w.t + DAY);
      const t = tendPlot(w, a, "plot");
      if (t.ok) {
        w = t.world;
        a = t.actor;
      }
    }
    expect(w.plots?.[0]?.growth).toBe(1);
    expect(plotStage(w.plots?.[0] as Plot)).toBe("ripe");
    const before = invCount(a.inventory, "roots");
    const h = gather(w, a, "what I planted in the garden");
    expect(h.ok).toBe(true);
    expect(invCount(h.actor.inventory, "roots")).toBeGreaterThan(before);
    expect(h.world.plots).toHaveLength(0);
    expect(h.facts.harvested).toBe(true);
  });

  test("plant, tend and harvest all practise the gardening skill", () => {
    const w0 = createWorld(11);
    const p = openSpot(w0);
    const planted = plant(w0, seeded(p), "roots");
    expect(planted.facts.skill).toBe("gardening");
    const w1 = advance(planted.world, planted.world.t + DAY);
    const tended = tendPlot(w1, planted.actor, "plot");
    expect(tended.ok).toBe(true);
    expect(tended.facts.skill).toBe("gardening");
    const ripe = { ...w1, plots: (w1.plots ?? []).map((x) => ({ ...x, growth: 1, health: 1 })) };
    const h = gather(ripe, planted.actor, "what I planted in the garden");
    expect(h.ok).toBe(true);
    expect(h.facts.skill).toBe("gardening");
  });

  test("perennial crops regrow after harvest", () => {
    const w0 = createWorld(11);
    const p = openSpot(w0);
    const ripe: Plot = {
      id: "p1",
      crop: "herbs",
      x: p.x,
      z: p.z,
      plantedAt: 0,
      growth: 1,
      care: 0.8,
      health: 1,
    };
    const w = { ...w0, plots: [ripe] };
    const h = harvestPlot(w, actor([], p), "harvest", undefined);
    expect(h?.ok).toBe(true);
    expect(h?.world.plots?.[0]?.growth).toBe(BUILDING.crops.herbs!.regrowTo);
  });

  test("failures are generic; tending a dead plot clears it", () => {
    const w0 = createWorld(11);
    const p = openSpot(w0);
    expect(plant(w0, actor(starterInventory(), p), "roots").text).toMatch(/nothing like that/);
    expect(plant(w0, actor(starterInventory(), p), "stone").ok).toBe(false);
    expect(tendPlot(w0, actor([], p), "").text).toMatch(/nothing planted/);
    expect(plant(w0, seeded({ x: 0, z: 0 }), "roots").ok).toBe(false);
    const dead: Plot = {
      id: "d",
      crop: "roots",
      x: p.x,
      z: p.z,
      plantedAt: 0,
      growth: 0.5,
      care: 0,
      health: 0,
    };
    const w = { ...w0, plots: [dead] };
    expect(plotStage(dead)).toBe("withered");
    expect(gather(w, actor([], p), "garden").ok).toBe(false);
    const t = tendPlot(w, actor([], p), "");
    expect(t.ok).toBe(true);
    expect(t.world.plots).toHaveLength(0);
  });

  test("growth is rate based: care, season and frost matter", () => {
    const w0 = createWorld(11);
    const p = openSpot(w0);
    const mk = (care: number): Plot[] => [
      { id: "a", crop: "roots", x: p.x, z: p.z, plantedAt: 0, growth: 0, care, health: 1 },
    ];
    const cared = growPlots(mk(1), w0, 1 * HOUR)[0] as Plot;
    const bare = growPlots(mk(0), w0, 1 * HOUR)[0] as Plot;
    expect(cared.growth).toBeGreaterThan(bare.growth);
    const winterT = WORLD_CONFIG.seasonDays * 3 * DAY + DAY;
    const g = growPlots(mk(1), w0, winterT)[0] as Plot;
    expect(g.growth).toBe(0);
    expect(g.health).toBeLessThan(1);
    const dead = advance({ ...w0, plots: mk(0) }, 80 * DAY);
    expect(plotStage(dead.plots?.[0] as Plot)).toBe("withered");
  });

  test("perception describes plots in plain words without numbers", () => {
    const w0 = createWorld(11);
    const p = openSpot(w0);
    const w = plant(w0, seeded(p), "roots").world;
    const text = perceive({ ...w, t: 12 * HOUR }, { ...p, heading: 0 }).text;
    expect(text).toMatch(/turned earth/);
  });
});

describe("determinism, catch-up, persistence, migration", () => {
  function lived(): WorldState {
    let w = createWorld(21);
    const p1 = openSpot(w);
    w = build(w, actor(LEAN(), p1), "lean-to").world;
    const p2 = openSpot(w, 90);
    return plant(w, actor(give([], ["roots", 1], ["herbs", 1]), p2), "roots").world;
  }

  test("deterministic: same inputs, identical output", () => {
    expect(JSON.stringify(lived())).toBe(JSON.stringify(lived()));
    expect(JSON.stringify(advance(lived(), 6 * DAY))).toBe(
      JSON.stringify(advance(lived(), 6 * DAY)),
    );
  });

  test("catch-up equals minute-by-minute stepping, with structures and plots present", () => {
    const w = lived();
    const span = 3 * DAY + 17;
    const jump = advance(w, w.t + span);
    let step = w;
    for (let i = 1; i <= span; i += 1) step = advance(step, w.t + i);
    expect(step).toEqual(jump);
    expect(jump.plots?.[0]?.growth).toBeGreaterThan(0);
    expect(jump.structures?.[0]?.integrity).toBeLessThan(1);
  });

  test("catch-up equals coarse stepping too", () => {
    const w = lived();
    const jump = advance(w, w.t + 9 * DAY);
    let step = w;
    for (let i = 1; i <= 9 * 4; i++) step = advance(step, w.t + i * 360);
    expect(step).toEqual(jump);
  });

  test("worlds without slice B state advance unchanged and gain nothing", () => {
    const { structures: _s, plots: _p, ...old } = createWorld(5);
    void _s;
    void _p;
    const adv = advance(old as WorldState, 2 * DAY);
    expect(adv.structures).toBeUndefined();
    expect(adv.plots).toBeUndefined();
  });

  test("migration adds empty structures and plots once, keeps everything else", () => {
    const { structures: _s, plots: _p, ...old } = createWorld(5);
    void _s;
    void _p;
    const saved = old as WorldState;
    const m = migrateWorld(saved);
    expect(m.structures).toEqual([]);
    expect(m.plots).toEqual([]);
    expect(m.nodes).toEqual(saved.nodes);
    expect(m.v).toBe(1);
    expect(m.ext).toEqual(saved.ext);
    expect(migrateWorld(m)).toBe(m);
    const { ext: _e, ...older } = old;
    void _e;
    const mm = migrateWorld(older as WorldState);
    expect(mm.ext?.layer).toBe(WORLD_CONFIG.expansion.layer);
    expect(mm.structures).toEqual([]);
  });

  test("state survives a JSON round trip and keeps working", () => {
    const w = lived();
    const back = JSON.parse(JSON.stringify(w)) as WorldState;
    expect(back).toEqual(w);
    expect(advance(back, w.t + DAY)).toEqual(advance(w, w.t + DAY));
  });

  test("empty lists are left alone", () => {
    const w = createWorld(3);
    expect(decayStructures([], w, 60)).toEqual([]);
    expect(growPlots([], w, 60)).toEqual([]);
  });
});

const BASE = { thought: "t", intent: "to try", expectation: "it works" };
describe("contracts", () => {
  test("new actions and log kinds parse", () => {
    expect(Action.safeParse({ type: "build", target: "a lean-to", ...BASE }).success).toBe(true);
    expect(Action.safeParse({ type: "plant", item: "roots", ...BASE }).success).toBe(true);
    expect(Action.safeParse({ type: "tend_plot", ...BASE }).success).toBe(true);
    expect(LogKind.safeParse("build").success).toBe(true);
    expect(LogKind.safeParse("garden").success).toBe(true);
  });
});
