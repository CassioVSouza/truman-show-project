// Slice B actions: build, plant, tend, harvest, mend a structure. Targets are free text; nothing is
// listed to the Resident and every failure sentence is plain and generic.
import { fail, sk, wearOut, type ActionResult, type Actor } from "./actions";
import { GARDEN_WORDS, SEED_ITEMS, type StructureDef } from "./building";
import { plotsOf, structuresOf } from "./buildingState";
import { WORLD_CONFIG, type WorldConfig } from "./config";
import { describeStack, findItem, invAdd, invCount, invRemove } from "./items";
import { dist, insideCabin, nearestOnPolyline } from "./map";
import { planWalkNear } from "./path";
import { rngFrom, strHash } from "./rng";
import type { Plot, Structure, Vec, WorldState } from "./types";
import { walkMapOf } from "./world";

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const round2 = (n: number): number => Math.round(n * 100) / 100;
const POINT = (p: Vec): Vec => ({ x: p.x, z: p.z });

/** Best structure whose words appear in the text (longest word wins). */
export function matchStructure(
  target: string,
  cfg: WorldConfig = WORLD_CONFIG,
): { id: string; def: StructureDef } | undefined {
  const t = target.toLowerCase();
  let best: { id: string; def: StructureDef } | undefined;
  let score = 0;
  for (const [id, def] of Object.entries(cfg.building.structures)) {
    for (const word of def.words) {
      if (t.includes(word) && word.length > score) {
        best = { id, def };
        score = word.length;
      }
    }
  }
  return best;
}

/** Open, dry, uncluttered ground at `p` (not in the cabin, not in water, not on a resource or station). */
function groundFree(
  w: WorldState,
  p: Vec,
  spacing: { structures: number; plots: number },
  cfg: WorldConfig,
): boolean {
  const b = cfg.building;
  const map = walkMapOf(w, cfg);
  if (insideCabin(map, p)) return false;
  if (Math.hypot(p.x, p.z) > map.radius - b.edgeMargin) return false;
  if (dist(p, map.pool) < map.pool.radius + b.clearWater) return false;
  if (dist(p, map.spring) < cfg.walk.springRadius + b.clearWater) return false;
  if ((map.ponds ?? []).some((pd) => dist(p, pd) < pd.radius + b.clearWater)) return false;
  if (dist(p, nearestOnPolyline(p, map.river)) < map.riverWidth / 2 + b.clearWater) return false;
  if (w.nodes.some((n) => dist(p, n) < b.clearNode)) return false;
  if (Object.values(map.stations).some((s) => dist(p, s) < b.clearStation)) return false;
  if (w.fires.some((f) => dist(p, f) < b.clearNode)) return false;
  if (structuresOf(w).some((s) => dist(p, s) < spacing.structures)) return false;
  if (plotsOf(w).some((q) => dist(p, q) < spacing.plots)) return false;
  return true;
}

const uniqueId = (prefix: string, w: WorldState, taken: { id: string }[]): string => {
  let n = taken.length;
  let id = `${prefix}_${Math.floor(w.t)}_${n}`;
  while (taken.some((x) => x.id === id)) id = `${prefix}_${Math.floor(w.t)}_${++n}`;
  return id;
};

// ---------------- build ----------------
export function build(
  w: WorldState,
  a: Actor,
  target: string,
  cfg: WorldConfig = WORLD_CONFIG,
): ActionResult {
  const b = cfg.building;
  const m = matchStructure(target, cfg);
  if (!m) return fail(w, a, "You turn the idea over, but cannot see how to build that.", 2);
  const { id: kind, def } = m;
  const enough = def.needs.map((n) => invCount(a.inventory, n.item) >= n.qty);
  if (!enough.some(Boolean))
    return fail(w, a, "You do not have what it would take to build that.", 2);
  if (!enough.every(Boolean))
    return fail(w, a, "You have some of what it needs, but not enough of it all.", 3);
  if ((def.tools ?? []).some((t) => invCount(a.inventory, t) < 1))
    return fail(w, a, "You have the makings, but something is still missing to work them.", 3);
  if (!groundFree(w, a.pos, { structures: b.spacing, plots: b.plotSpacing }, cfg))
    return fail(w, a, "There is no good, clear ground here to build on.", 2);
  let inv = a.inventory;
  for (const n of def.needs) inv = invRemove(inv, n.item, n.qty).inventory;
  const structures = structuresOf(w);
  const s: Structure = {
    id: uniqueId(kind, w, structures),
    kind,
    x: round2(a.pos.x),
    z: round2(a.pos.z),
    builtAt: w.t,
    integrity: 1,
  };
  const minutes = def.minutes * (1.4 - b.build.skillMinutes * sk(a, "crafting"));
  let result: ActionResult = {
    ok: true,
    minutes,
    text: def.made,
    world: { ...w, structures: [...structures, s] },
    actor: { ...a, inventory: inv },
    facts: {
      work: "build",
      effort: b.build.effort,
      skill: "crafting",
      item: kind,
      structure: s.id,
    },
  };
  for (const t of def.tools ?? []) result = wearOut(result, t, cfg);
  return result;
}

// ---------------- mend a standing structure ----------------
/** Returns undefined when the text names no structure within reach, so the caller can try other meanings. */
export function repairStructure(
  w: WorldState,
  a: Actor,
  text: string,
  cfg: WorldConfig = WORLD_CONFIG,
): ActionResult | undefined {
  const m = matchStructure(text, cfg);
  if (!m) return undefined;
  const s = structuresOf(w)
    .filter((x) => x.kind === m.id && dist(x, a.pos) <= cfg.reach + 1)
    .sort((p, q) => dist(p, a.pos) - dist(q, a.pos))[0];
  if (!s) return undefined;
  const xr = cfg.building.repair;
  if (s.integrity >= xr.needsBelow) return fail(w, a, "It stands sound and needs no mending.", 2);
  const mat = m.def.repair;
  if (invCount(a.inventory, mat.item) < mat.qty)
    return fail(w, a, "You have nothing to mend it with.");
  const gain = mat.gain * (xr.baseSkill + xr.skillGain * sk(a, "crafting"));
  return {
    ok: true,
    minutes: xr.minutes,
    text: "You work at it until it stands firm again.",
    world: {
      ...w,
      structures: structuresOf(w).map((x) =>
        x.id === s.id ? { ...x, integrity: clamp01(x.integrity + gain) } : x,
      ),
    },
    actor: { ...a, inventory: invRemove(a.inventory, mat.item, mat.qty).inventory },
    facts: { work: "repair", effort: xr.effort, skill: "crafting", item: s.kind },
  };
}

// ---------------- plant ----------------
export function plant(
  w: WorldState,
  a: Actor,
  item: string,
  cfg: WorldConfig = WORLD_CONFIG,
): ActionResult {
  const g = cfg.building.garden;
  const seeds = a.inventory.filter((s) => SEED_ITEMS[s.item] !== undefined);
  const stack = findItem(seeds, item.toLowerCase());
  if (!stack) return fail(w, a, "You have nothing like that to put in the ground.", 2);
  const crop = SEED_ITEMS[stack.item] as string;
  if (!groundFree(w, a.pos, { structures: 1.2, plots: cfg.building.plotSpacing }, cfg))
    return fail(w, a, "The ground here is no place to plant anything.", 2);
  const plots = plotsOf(w);
  const p: Plot = {
    id: uniqueId("plot", w, plots),
    crop,
    x: round2(a.pos.x),
    z: round2(a.pos.z),
    plantedAt: w.t,
    growth: 0,
    care: 0.6,
    health: clamp01(0.5 + 0.5 * (stack.condition ?? 1)),
  };
  return {
    ok: true,
    minutes: g.plantMinutes * (1.3 - g.skillPlant * sk(a, g.skill)),
    text: "You loosen the soil with your hands and bury it, then press the earth down.",
    world: { ...w, plots: [...plots, p] },
    actor: { ...a, inventory: invRemove(a.inventory, stack.item, 1).inventory },
    facts: { work: "garden", effort: g.effort, skill: g.skill, plot: p.id },
  };
}

// ---------------- tend ----------------
function nearestPlot(
  w: WorldState,
  a: Actor,
  cfg: WorldConfig,
  only?: (p: Plot) => boolean,
): Plot | undefined {
  return plotsOf(w)
    .filter((p) => dist(p, a.pos) <= cfg.gatherSearchRadius && (!only || only(p)))
    .sort((p, q) => dist(p, a.pos) - dist(q, a.pos))[0];
}

export function tendPlot(
  w: WorldState,
  a: Actor,
  _target: string,
  cfg: WorldConfig = WORLD_CONFIG,
): ActionResult {
  const g = cfg.building.garden;
  const p = nearestPlot(w, a, cfg);
  if (!p) return fail(w, a, "There is nothing planted close by to look after.", 2);
  const walk = planWalkNear(walkMapOf(w, cfg), a.pos, p, cfg.reach, cfg);
  if (!walk.reached) return fail(w, a, "You cannot find a clear way to reach it.");
  const here: Actor = { ...a, pos: POINT(walk.points[walk.points.length - 1] as Vec) };
  const common = { work: "garden", effort: g.effort, skill: g.skill, plot: p.id };
  if (p.health <= 0) {
    return {
      ok: true,
      minutes: walk.minutes + g.tendMinutes / 2,
      text: "You pull out the dead stalks and clear the ground.",
      world: { ...w, plots: plotsOf(w).filter((x) => x.id !== p.id) },
      actor: here,
      facts: common,
      walk,
    };
  }
  if (p.care >= g.tendedAbove)
    return { ...fail(w, here, "It already looks well looked after.", walk.minutes + 2), walk };
  const gain = g.careGain * (1 - g.skillCare + 2 * g.skillCare * sk(a, g.skill));
  return {
    ok: true,
    minutes: walk.minutes + g.tendMinutes,
    text: "You pull weeds, loosen the earth and water the roots.",
    world: {
      ...w,
      plots: plotsOf(w).map((x) => (x.id === p.id ? { ...x, care: clamp01(x.care + gain) } : x)),
    },
    actor: here,
    facts: common,
    walk,
  };
}

// ---------------- harvest (reached through gather) ----------------
/** Returns undefined unless the text means the garden and a plot lies within search range. */
export function harvestPlot(
  w: WorldState,
  a: Actor,
  target: string,
  _minutes: number | undefined,
  cfg: WorldConfig = WORLD_CONFIG,
): ActionResult | undefined {
  const t = target.toLowerCase();
  if (!GARDEN_WORDS.some((x) => t.includes(x))) return undefined;
  const g = cfg.building.garden;
  if (!nearestPlot(w, a, cfg)) return undefined;
  const ripe = nearestPlot(w, a, cfg, (p) => p.growth >= 1 && p.health > 0);
  if (!ripe) return fail(w, a, "Nothing you planted here is ready to take yet.", 3);
  const crop = cfg.building.crops[ripe.crop];
  if (!crop) return undefined;
  const walk = planWalkNear(walkMapOf(w, cfg), a.pos, ripe, cfg.reach, cfg);
  if (!walk.reached) return fail(w, a, "You cannot find a clear way to reach it.");
  const here: Actor = { ...a, pos: POINT(walk.points[walk.points.length - 1] as Vec) };
  const rng = rngFrom(w.seed, w.t, strHash(ripe.id), invCount(a.inventory, ripe.crop));
  const expected =
    crop.yield * (0.5 + 0.5 * ripe.health) * (1 + g.yieldSkill * (sk(a, g.skill) - 0.5));
  const units = Math.max(1, Math.floor(expected + rng()));
  const item = Object.entries(SEED_ITEMS).find(([, c]) => c === ripe.crop)?.[0] as string;
  const plots = crop.perennial
    ? plotsOf(w).map((x) => (x.id === ripe.id ? { ...x, growth: crop.regrowTo } : x))
    : plotsOf(w).filter((x) => x.id !== ripe.id);
  return {
    ok: true,
    minutes: walk.minutes + g.harvestMinutes,
    text: `You harvest ${describeStack({ item, qty: units })}.`,
    world: { ...w, plots },
    actor: { ...here, inventory: invAdd(a.inventory, item, units) },
    facts: {
      work: "garden",
      effort: g.effort,
      skill: g.skill,
      plot: ripe.id,
      gathered: units,
      item,
      harvested: true,
    },
    walk,
  };
}
