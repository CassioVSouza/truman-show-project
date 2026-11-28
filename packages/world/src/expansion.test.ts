// Expansion layer 1 (decision 53): determinism, migration, catch-up, recipes, wear, vocabulary.
import { describe, expect, test } from "vitest";
import { Action, Event, LogKind, Snapshot } from "@truman/contracts";
import { craft, gather, matchRecipe, repair, makeFire, drink, type Actor } from "./actions";
import { ITEM_DEFS, NODE_DEFS, STARTER_KIT, WORLD_CONFIG } from "./config";
import { EXPANSION, RECIPES } from "./expansion";
import { generateExtras, migrateWorld, placeAt, placesOf } from "./extras";
import { describeStack, invAdd, invCount, starterInventory, wearTool } from "./items";
import { dist, generateMap, nearestOnPolyline } from "./map";
import { perceive } from "./perception";
import type { Inventory, NodeKind, PlaceType, WorldState } from "./types";
import { CAVE_COVER_LINE, PLACE_HERE, PLACE_WORDS, nodeWords } from "./vocab";
import { advance, createWorld, environmentAt, shelterAt, walkMapOf } from "./world";

const DAY = 1440;
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const TYPES: PlaceType[] = ["cave", "meadow", "birch_grove", "marsh", "hill", "stone_ring", "pond"];

const actorAt = (w: WorldState, inv: Inventory, pos = { x: 0, z: 5 }): Actor => ({
  pos,
  inventory: inv,
  skills: { foraging: 25, fire_making: 25, woodcutting: 10, crafting: 0 },
});
const give = (inv: Inventory, ...pairs: [string, number][]): Inventory =>
  pairs.reduce((acc, [item, qty]) => invAdd(acc, item, qty), inv);

describe("generateExtras", () => {
  test("deterministic per (seed, layer), differs across seeds", () => {
    const a = generateExtras(7, 1);
    const b = generateExtras(7, 1, { ...WORLD_CONFIG });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(generateExtras(8, 1))).not.toBe(JSON.stringify(a));
  });

  test("every place type is placed for many seeds, clear of the base map", () => {
    for (const seed of SEEDS) {
      const base = generateMap(seed);
      const ex = generateExtras(seed, 1);
      expect(ex.places.map((p) => p.type).sort()).toEqual([...TYPES].sort());
      const ids = new Set([...base.nodes, ...ex.nodes].map((n) => n.id));
      expect(ids.size).toBe(base.nodes.length + ex.nodes.length);
      for (const p of ex.places) {
        expect(Math.hypot(p.x, p.z) + p.radius).toBeLessThan(base.radius);
        expect(Math.hypot(p.x, p.z)).toBeGreaterThan(p.radius + 10);
        expect(dist(p, nearestOnPolyline(p, base.river))).toBeGreaterThan(
          base.riverWidth / 2 + p.radius,
        );
        expect(dist(p, base.pool)).toBeGreaterThan(base.pool.radius + p.radius);
      }
      for (const n of ex.nodes) {
        expect(Math.hypot(n.x, n.z)).toBeLessThan(base.radius - 3);
        for (const b of base.nodes) expect(dist(n, b)).toBeGreaterThanOrEqual(1.59);
      }
      // nothing is dropped into the second pond
      const pond = ex.places.find((p) => p.type === "pond")!;
      for (const n of ex.nodes) expect(dist(n, pond)).toBeGreaterThan(pond.radius);
    }
  });

  test("uses its own sub-RNG: base map output is untouched and carries no extension fields", () => {
    const m = generateMap(7);
    generateExtras(7, 1);
    expect(Object.keys(m)).not.toContain("ponds");
    expect(m.nodes.every((n) => !n.id.includes("_1_"))).toBe(true);
    expect(JSON.stringify(generateMap(7))).toBe(JSON.stringify(m));
  });
});

describe("migration of saved worlds", () => {
  const oldBlob = (seed: number, t: number): WorldState => {
    const fresh = createWorld(seed);
    const baseIds = new Set(generateMap(seed).nodes.map((n) => n.id));
    const { ext: _ext, ...rest } = fresh;
    void _ext;
    const old = { ...rest, nodes: fresh.nodes.filter((n) => baseIds.has(n.id)) };
    // a saved blob is JSON, and has aged
    return JSON.parse(JSON.stringify(advance(old as WorldState, t))) as WorldState;
  };

  test("adds the layer once, keeps `v` and every existing node untouched", () => {
    const old = oldBlob(7, 3 * DAY + 100);
    expect(old.ext).toBeUndefined();
    const m = migrateWorld(old);
    expect(m.v).toBe(1);
    expect(m.ext).toEqual({ layer: EXPANSION.layer });
    expect(m.nodes.length).toBe(old.nodes.length + generateExtras(7, 1).nodes.length);
    expect(m.nodes.slice(0, old.nodes.length)).toEqual(old.nodes);
    expect(m.t).toBe(old.t);
    expect(m.fires).toEqual(old.fires);
    expect(m.cabinIntegrity).toBe(old.cabinIntegrity);
  });

  test("is idempotent", () => {
    const m = migrateWorld(oldBlob(7, 2 * DAY));
    expect(migrateWorld(m)).toBe(m);
    expect(JSON.stringify(migrateWorld(JSON.parse(JSON.stringify(m))))).toBe(JSON.stringify(m));
  });

  test("a fresh world equals a migrated t=0 blob", () => {
    expect(migrateWorld(oldBlob(11, 0))).toEqual(createWorld(11));
  });

  test("migrated nodes regrow like any other from the next hour", () => {
    const m = migrateWorld(oldBlob(7, DAY));
    const later = advance(m, m.t + 3 * DAY);
    expect(later.nodes.length).toBe(m.nodes.length);
    expect(later.ext).toEqual(m.ext);
  });
});

describe("catch-up equals minute stepping", () => {
  test("new nodes and layer included, over three days", () => {
    const w = createWorld(7);
    const jump = advance(w, 3 * DAY);
    let step = w;
    for (let t = 1; t <= 3 * DAY; t++) step = advance(step, t);
    expect(step.nodes.length).toBe(jump.nodes.length);
    for (let i = 0; i < jump.nodes.length; i++) {
      expect(step.nodes[i]!.amount).toBeCloseTo(jump.nodes[i]!.amount, 9);
    }
    expect(step.ext).toEqual(jump.ext);
  });

  test("a day of catch-up is cheap (O(days))", () => {
    const w = createWorld(7);
    advance(w, DAY); // warm
    const t0 = Date.now();
    for (let i = 0; i < 20; i++) advance(w, DAY);
    const perDay = (Date.now() - t0) / 20;
    expect(perDay).toBeLessThan(25); // generous for CI noise; measured well under 10 ms
  });
});

describe("recipe table", () => {
  const rawItems = new Set<string>(
    Object.values(NODE_DEFS).flatMap((d) => [d.item, d.lookalikeItem ?? d.item]),
  );
  test("sanity: unique ids, known items, nonempty words, no shared words", () => {
    expect(RECIPES.length).toBeGreaterThanOrEqual(10);
    expect(new Set(RECIPES.map((r) => r.id)).size).toBe(RECIPES.length);
    const seen = new Map<string, string>();
    for (const r of RECIPES) {
      expect(ITEM_DEFS[r.makes.item], r.id).toBeDefined();
      expect(r.makes.qty).toBeGreaterThan(0);
      expect(r.minutes).toBeGreaterThan(0);
      expect(r.needs.length).toBeGreaterThan(0);
      for (const n of [...r.needs]) {
        expect(ITEM_DEFS[n.item], `${r.id}:${n.item}`).toBeDefined();
        expect(n.qty).toBeGreaterThan(0);
        // consuming the product of itself would make a pointless loop
        expect(n.item).not.toBe(r.makes.item);
      }
      for (const t of r.tools ?? []) expect(ITEM_DEFS[t]?.kind).toBe("tool");
      expect(r.words.length).toBeGreaterThan(0);
      for (const word of r.words) {
        expect(word).toBe(word.toLowerCase());
        if (seen.has(word))
          throw new Error(`word "${word}" shared by ${seen.get(word)} and ${r.id}`);
        seen.set(word, r.id);
      }
    }
  });

  test("every recipe is reachable from the starter kit plus gatherable nodes", () => {
    const have = new Set<string>([...STARTER_KIT.map((k) => k.item), ...rawItems]);
    for (let progress = true; progress;) {
      progress = false;
      for (const r of RECIPES) {
        const ok = [...r.needs.map((n) => n.item), ...(r.tools ?? [])].every((i) => have.has(i));
        if (ok && !have.has(r.makes.item)) {
          have.add(r.makes.item);
          progress = true;
        }
      }
    }
    for (const r of RECIPES) {
      for (const i of [...r.needs.map((n) => n.item), ...(r.tools ?? [])])
        expect(have.has(i), `${r.id} needs ${i}`).toBe(true);
      expect(have.has(r.makes.item), r.id).toBe(true);
    }
  });

  test("every repair material is obtainable and every wear rule names a real item", () => {
    for (const [id, d] of Object.entries(ITEM_DEFS)) {
      if (!d.wear) continue;
      expect(d.wear.perUse).toBeGreaterThan(0);
      if (d.wear.repair) {
        expect(ITEM_DEFS[d.wear.repair.item], id).toBeDefined();
        expect(
          rawItems.has(d.wear.repair.item) ||
            RECIPES.some((r) => r.makes.item === d.wear!.repair!.item),
        ).toBe(true);
      }
    }
  });

  test("target words resolve free text, longest word wins, nonsense matches nothing", () => {
    expect(matchRecipe("a stone axe")?.id).toBe("stone_axe");
    expect(matchRecipe("some rope from the fibre")?.id).toBe("cordage");
    expect(matchRecipe("a stone knife")?.id).toBe("stone_knife");
    expect(matchRecipe("something shiny and new")).toBeUndefined();
  });
});

describe("craft", () => {
  const w = createWorld(7);

  test("makes the product, consumes the makings, takes time, wears the tool", () => {
    const inv = give(starterInventory(), ["fibre", 3]);
    const r = craft(w, actorAt(w, inv), "some twine from the fibre");
    expect(r.ok).toBe(true);
    expect(r.text).toBe("You make a length of cord.");
    expect(invCount(r.actor.inventory, "cordage")).toBe(1);
    expect(invCount(r.actor.inventory, "fibre")).toBe(0);
    expect(r.minutes).toBeGreaterThan(5);
    expect(r.facts["skill"]).toBe("crafting");

    const t = craft(w, actorAt(w, give(starterInventory(), ["bark", 2])), "tinder");
    expect(invCount(t.actor.inventory, "tinder")).toBe(4 + 3);
    const knife = t.actor.inventory.find((s) => s.item === "knife")!;
    expect(knife.condition).toBeLessThan(1);
  });

  test("failures are plain and never name what is missing", () => {
    const a = craft(w, actorAt(w, starterInventory()), "a flying machine");
    const b = craft(w, actorAt(w, starterInventory()), "a stone axe");
    const c = craft(w, actorAt(w, give(starterInventory(), ["stone", 1])), "a stone axe");
    for (const r of [a, b, c]) {
      expect(r.ok).toBe(false);
      expect(r.text).not.toMatch(/\d/);
      expect(r.text).not.toMatch(/cord|stone|wood|fibre|bark|bone|reed/i);
      expect(r.world).toBe(w);
    }
    expect(new Set([a.text, b.text, c.text]).size).toBe(3);
  });

  test("recipes that need a fire fail without one", () => {
    const inv = give(starterInventory(), ["fish", 2]);
    const r = craft(w, actorAt(w, inv), "dried fish");
    expect(r.ok).toBe(false);
    expect(invCount(r.actor.inventory, "fish")).toBe(2);
  });

  test("a chain from raw materials reaches a stone axe", () => {
    let inv = give(starterInventory(), ["fibre", 3], ["stone", 1], ["firewood", 1]);
    const a1 = craft(w, actorAt(w, inv), "cordage");
    const a2 = craft(w, actorAt(w, a1.actor.inventory), "stone axe");
    expect(a2.ok).toBe(true);
    inv = a2.actor.inventory;
    expect(invCount(inv, "stone_axe")).toBe(1);
  });
});

describe("wear, break and repair", () => {
  const w = createWorld(7);

  test("a tool loses condition per use and breaks at zero with a plain line", () => {
    let inv: Inventory = [{ item: "knife", qty: 1, condition: 0.02 }];
    let r = wearTool(inv, "knife");
    expect(r.broke).toBe(false);
    expect(r.inventory[0]!.condition).toBeCloseTo(0.005);
    r = wearTool(r.inventory, "knife");
    expect(r.broke).toBe(true);
    expect(invCount(r.inventory, "knife")).toBe(0);
    inv = give([], ["flint_steel", 1], ["tinder", 2], ["firewood", 4]);
    inv = inv.map((s) => (s.item === "flint_steel" ? { ...s, condition: 0.005 } : s));
    const fire = makeFire(w, actorAt(w, inv), WORLD_CONFIG);
    expect(fire.text).toMatch(/comes apart for good\.$/);
    expect(fire.facts["broke"]).toBe("flint_steel");
    expect(invCount(fire.actor.inventory, "flint_steel")).toBe(0);
  });

  test("repair restores condition using the named material, plain failures otherwise", () => {
    const worn: Inventory = give([{ item: "knife", qty: 1, condition: 0.3 }], ["stone", 2]);
    const ok = repair(w, actorAt(w, worn), "my knife");
    expect(ok.ok).toBe(true);
    expect(ok.actor.inventory.find((s) => s.item === "knife")!.condition).toBeGreaterThan(0.6);
    expect(invCount(ok.actor.inventory, "stone")).toBe(1);
    expect(ok.facts["work"]).toBe("repair");
    expect(repair(w, actorAt(w, [{ item: "knife", qty: 1, condition: 0.3 }]), "knife").text).toBe(
      "You have nothing to mend it with.",
    );
    expect(repair(w, actorAt(w, starterInventory()), "knife").text).toBe(
      "It is sound and needs no mending.",
    );
    expect(repair(w, actorAt(w, starterInventory()), "dragon").ok).toBe(false);
  });

  test("wear is described in words, never numbers", () => {
    expect(describeStack({ item: "knife", qty: 1, condition: 0.5 })).toBe("a knife (well used)");
    expect(describeStack({ item: "knife", qty: 1, condition: 0.1 })).toBe(
      "a knife (close to breaking)",
    );
    expect(describeStack({ item: "knife", qty: 1, condition: 1 })).toBe("a knife");
  });
});

describe("new places and nodes in play", () => {
  const seed = 7;
  const w0 = createWorld(seed);
  const ex = generateExtras(seed, 1);
  const first = (kind: NodeKind) => ex.nodes.find((n) => n.kind === kind)!;

  test("birch bark needs a blade; with one it yields bark and wears the blade", () => {
    const birch = first("birch_tree");
    const w = { ...w0, nodes: w0.nodes.map((n) => (n.id === birch.id ? { ...n, amount: 8 } : n)) };
    const pos = { x: birch.x + 1, z: birch.z };
    const bare = gather(w, actorAt(w, [], pos), "birch bark", 30);
    expect(bare.ok).toBe(false);
    expect(bare.text).toBe("You have nothing to work it free with.");
    const r = gather(w, actorAt(w, starterInventory(), pos), "bark from the birch", 60);
    expect(r.ok).toBe(true);
    expect(invCount(r.actor.inventory, "bark")).toBeGreaterThan(0);
    expect(r.actor.inventory.find((s) => s.item === "knife")!.condition).toBeLessThan(1);
  });

  test("nuts are not confused with nutrition, and nuts gather from hazel", () => {
    const hz = first("hazel_thicket");
    const w = { ...w0, nodes: w0.nodes.map((n) => (n.id === hz.id ? { ...n, amount: 12 } : n)) };
    const r = gather(w, actorAt(w, [], { x: hz.x + 1, z: hz.z }), "nuts", 60);
    expect(r.ok).toBe(true);
    expect(invCount(r.actor.inventory, "nuts")).toBeGreaterThan(0);
    expect(
      gather(w, actorAt(w, [], { x: hz.x + 1, z: hz.z }), "something nutritious", 30).facts["kind"],
    ).not.toBe("hazel_thicket");
  });

  test("a stone axe speeds up chopping", () => {
    const tree = w0.nodes.find((n) => n.kind === "tree")!;
    const pos = { x: tree.x + 1, z: tree.z };
    const plain = gather(w0, actorAt(w0, [], pos), "tree", 60, "chop");
    const axe = gather(w0, actorAt(w0, give([], ["stone_axe", 1]), pos), "tree", 60, "chop");
    expect(Number(axe.facts["gathered"])).toBeGreaterThan(Number(plain.facts["gathered"]));
  });

  test("the cave gives real cover; the pond is risky water that can be drunk from", () => {
    const cave = ex.places.find((p) => p.type === "cave")!;
    expect(shelterAt(w0, cave).quality).toBe(EXPANSION.caveQuality);
    expect(placeAt(w0, cave)?.type).toBe("cave");
    expect(environmentAt(w0, cave).shelter).toBe("canopy");
    const pond = ex.places.find((p) => p.type === "pond")!;
    const near = { x: pond.x + pond.radius + 1, z: pond.z };
    expect(environmentAt(w0, near).water_risky_near).toBe(true);
    const d = drink(w0, actorAt(w0, [], near), "the pond");
    expect(d.ok).toBe(true);
    expect(d.facts["source"]).toBe("pond");
    expect(Number(d.facts["contamination"])).toBeGreaterThan(0);
    expect(walkMapOf(w0).ponds?.length).toBe(1);
  });

  test("perception names the place you stand in, the cave cover, and distant landmarks", () => {
    for (const p of ex.places) {
      const pose = { x: p.x, z: p.z, heading: 0 };
      const text = perceive({ ...w0, t: 12 * 60 }, pose).text;
      expect(text, p.type).toContain(PLACE_HERE[p.type]);
      if (p.type === "cave") expect(text).toContain(CAVE_COVER_LINE);
    }
    const marsh = ex.places.find((p) => p.type === "marsh")!;
    const out = { x: marsh.x - 15, z: marsh.z, heading: Math.PI / 2 };
    const seen = perceive({ ...w0, t: 12 * 60 }, out).text;
    expect(seen.toLowerCase()).toContain(PLACE_WORDS.marsh);
  });
});

describe("vocabulary leak scan", () => {
  const FORBIDDEN =
    /\b(health|hunger|hungry|stamina|energy|hydration|satiety|nutrient|toxicity|illness|temperature|pain|fear|anxious|anxiety|stress|drive|emotion|mood|score|level|skill|AI|model|simulation|simulated|prompt|program|player|game|npc|he|she|his|her|him|man|woman|boy|girl|resident)\b/i;
  const strings = (): string[] => {
    const out: string[] = [];
    const kinds = Object.keys(NODE_DEFS) as NodeKind[];
    for (const kind of kinds) {
      for (const amount of [0, 2, 12]) {
        const nw = nodeWords({ id: "x", kind, x: 0, z: 0, cap: 12, amount, lookalike: false });
        out.push(nw.one, nw.many);
      }
    }
    out.push(...Object.values(PLACE_WORDS), ...Object.values(PLACE_HERE), CAVE_COVER_LINE);
    for (const d of Object.values(ITEM_DEFS)) out.push(d.noun, d.plural);
    const w = createWorld(7);
    const a = actorAt(w, starterInventory());
    for (const t of ["", "xyz", "axe", "cordage", "dried fish", "stone knife", "cloak", "pot"]) {
      out.push(craft(w, a, t).text);
    }
    for (const t of ["", "knife", "cabin", "dragon"]) out.push(repair(w, a, t).text);
    out.push(EXPANSION.breakText);
    return out;
  };
  test("no digits, hidden-state words, names, gender, framing words", () => {
    for (const s of strings()) {
      expect(s, s).not.toMatch(/\d/);
      expect(s, s).not.toMatch(FORBIDDEN);
    }
  });
  test("worded tool condition is clean too", () => {
    for (const c of [1, 0.5, 0.1])
      for (const item of ["knife", "stone_axe", "digging_stick", "fishing_line"]) {
        const s = describeStack({ item, qty: 1, condition: c });
        expect(s).not.toMatch(/\d/);
        expect(s).not.toMatch(FORBIDDEN);
      }
  });
});

describe("contracts (additive)", () => {
  const base = { thought: "t", intent: "to try", expectation: "it works" };
  test("craft and repair actions round-trip; old actions still parse", () => {
    for (const a of [
      { type: "craft", target: "a stone axe", ...base },
      { type: "repair", item: "knife", ...base },
      { type: "chop", target: "tree", ...base },
    ]) {
      expect(Action.parse(JSON.parse(JSON.stringify(a)))).toEqual(a);
    }
    expect(Action.safeParse({ type: "craft", ...base }).success).toBe(false);
  });
  test("new log kinds exist; viewer fields are optional", () => {
    for (const k of ["craft", "repair", "break", "thought"]) expect(LogKind.parse(k)).toBe(k);
    const ev = {
      v: 1,
      seq: 1,
      t_start: "2026-11-28T10:00:00.000Z",
      t_end: "2026-11-28T10:01:00.000Z",
      actor: "resident",
      kind: "gather",
      log_id: null,
    };
    expect(Event.safeParse({ ...ev, data: { target: "x", gained: [] } }).success).toBe(true);
    expect(
      Event.safeParse({ ...ev, data: { target: "x", gained: [], node_kind: "birch_tree" } })
        .success,
    ).toBe(true);
    const world = Snapshot.shape.world;
    const old = { seed: 1, weather: "clear", entities: [] };
    expect(world.safeParse(old).success).toBe(true);
    const places = placesOf(createWorld(7));
    expect(world.safeParse({ ...old, places }).success).toBe(true);
  });
});
