// Expansion layer (decision 53). `generateExtras(seed, layer)` adds places and resource nodes on top of
// the base map WITHOUT touching it: it has its own sub-RNG stream, reads the base map only to stay clear
// of it, and the live generateMap output stays byte-identical. Saved worlds pick the layer up through
// `migrateWorld` (idempotent; `v` does not change).
import { abundanceRamp, seasonAt } from "./climate";
import { NODE_DEFS, WORLD_CONFIG, type WorldConfig } from "./config";
import type { PlaceDef } from "./expansion";
import { dist, generateMap, nearestOnPolyline, polar } from "./map";
import { effectiveCapacity } from "./resources";
import { rand01, rngFrom } from "./rng";
import type { NodeKind, Place, ResourceNode, Vec, WorldState } from "./types";

export interface Extras {
  layer: number;
  places: Place[];
  nodes: ResourceNode[]; // amounts 0; see seedExtraNodes
}

const STREAM = 5300; // sub-RNG stream id, kept apart from every base-map stream
const cache = new Map<string, Extras>();
const round2 = (n: number): number => Math.round(n * 100) / 100;

export function generateExtras(
  seed: number,
  layer: number,
  cfg: WorldConfig = WORLD_CONFIG,
): Extras {
  const key = `${seed}:${layer}`;
  const useCache = cfg === WORLD_CONFIG;
  if (useCache) {
    const hit = cache.get(key);
    if (hit) return hit;
  }
  const out = buildExtras(seed, layer, cfg);
  if (useCache) cache.set(key, out);
  return out;
}

function buildExtras(seed: number, layer: number, cfg: WorldConfig): Extras {
  const xc = cfg.expansion;
  const defs: PlaceDef[] = xc.layers[layer] ?? [];
  const base = generateMap(seed, cfg);
  const mc = cfg.map;
  const rng = rngFrom(seed, STREAM, layer);
  const places: Place[] = [];
  const nodes: ResourceNode[] = [];
  const counters: Partial<Record<NodeKind, number>> = {};
  const stations = [base.stations.forest_edge, base.stations.clearing];

  const placeFree = (c: Vec, r: number, wet: boolean): boolean =>
    base.nodes.every((n) => dist(c, n) >= (wet ? r + 0.8 : xc.clearCore)) &&
    Math.hypot(c.x, c.z) + r <= base.radius - xc.edgeMargin &&
    Math.hypot(c.x, c.z) >= xc.cabinClear + r &&
    dist(c, nearestOnPolyline(c, base.river)) >= base.riverWidth / 2 + r + xc.gap &&
    dist(c, base.pool) >= base.pool.radius + r + xc.gap &&
    dist(c, base.spring) >= r + xc.gap + 2 &&
    stations.every((s) => dist(c, s) >= r + xc.gap) &&
    places.every((p) => dist(c, p) >= p.radius + r + xc.gap);

  const nodeFree = (p: Vec, kind: NodeKind): boolean => {
    if (Math.hypot(p.x, p.z) > base.radius - 4) return false;
    if (dist(p, base.spring) < 2) return false;
    if (dist(p, base.pool) < base.pool.radius + 1.5) return false;
    if (
      kind !== "fish_shoal" &&
      dist(p, nearestOnPolyline(p, base.river)) < base.riverWidth / 2 + 0.6
    )
      return false;
    for (const s of Object.values(base.stations)) if (dist(p, s) < 1) return false;
    for (const n of base.nodes) if (dist(p, n) < mc.nodeSpacing) return false;
    for (const n of nodes) if (dist(p, n) < mc.nodeSpacing) return false;
    for (const pl of places) if (pl.type === "pond" && dist(p, pl) < pl.radius + 0.6) return false;
    return true;
  };

  const push = (placeId: string, kind: NodeKind, p: Vec): void => {
    const idx = (counters[kind] = (counters[kind] ?? 0) + 1);
    nodes.push({
      id: `${placeId}_${kind}_${idx}`,
      kind,
      x: round2(p.x),
      z: round2(p.z),
      cap: NODE_DEFS[kind].cap,
      amount: 0,
      lookalike: rand01(seed, STREAM + 1, layer, nodes.length) < NODE_DEFS[kind].lookalikeChance,
    });
  };

  for (const def of defs) {
    let centre: Vec | null = null;
    for (let i = 0; i < xc.placeAttempts && !centre; i++) {
      const a = rng() * Math.PI * 2;
      const d = def.minDist + rng() * (def.maxDist - def.minDist);
      const c = polar(a, d);
      if (placeFree(c, def.radius, def.type === "pond")) centre = c;
    }
    if (!centre) continue;
    const place: Place = {
      id: `${def.type}_${layer}`,
      type: def.type,
      x: round2(centre.x),
      z: round2(centre.z),
      radius: def.radius,
      layer,
    };
    places.push(place);
    if (def.ring) {
      const a0 = rng() * Math.PI * 2;
      for (let i = 0; i < def.ring.count; i++) {
        const p = polar(a0 + (i * Math.PI * 2) / def.ring.count, def.ring.radius);
        const q = { x: place.x + p.x, z: place.z + p.z };
        if (nodeFree(q, def.ring.kind)) push(place.id, def.ring.kind, q);
      }
    }
    const inner = def.nodeInner ?? 0;
    const outer = def.nodeOuter ?? def.radius;
    for (const [kindStr, count] of Object.entries(def.counts)) {
      const kind = kindStr as NodeKind;
      for (let i = 0; i < (count ?? 0); i++) {
        for (let attempt = 0; attempt < xc.nodeAttempts; attempt++) {
          const a = rng() * Math.PI * 2;
          const r = Math.sqrt(inner * inner + rng() * (outer * outer - inner * inner));
          const q = { x: place.x + Math.sin(a) * r, z: place.z + Math.cos(a) * r };
          if (nodeFree(q, kind)) {
            push(place.id, kind, q);
            break;
          }
        }
      }
    }
  }
  return { layer, places, nodes };
}

/** Places present in this world (every layer up to the one applied). Empty before migration. */
export function placesOf(w: WorldState, cfg: WorldConfig = WORLD_CONFIG): Place[] {
  if (!w.ext) return [];
  const out: Place[] = [];
  for (let l = 1; l <= w.ext.layer; l++) out.push(...generateExtras(w.seed, l, cfg).places);
  return out;
}

/** Static expansion nodes (obstacle geometry; amounts live in `w.nodes`). */
export function extraNodesOf(w: WorldState, cfg: WorldConfig = WORLD_CONFIG): ResourceNode[] {
  if (!w.ext) return [];
  const out: ResourceNode[] = [];
  for (let l = 1; l <= w.ext.layer; l++) out.push(...generateExtras(w.seed, l, cfg).nodes);
  return out;
}

export function placeAt(w: WorldState, p: Vec, cfg: WorldConfig = WORLD_CONFIG): Place | undefined {
  let best: Place | undefined;
  let bd = Infinity;
  for (const pl of placesOf(w, cfg)) {
    const d = dist(p, pl);
    if (d <= pl.radius && d < bd) {
      best = pl;
      bd = d;
    }
  }
  return best;
}

/**
 * Bring a saved world up to the current expansion layer. Idempotent (a second call returns the same
 * object), never changes existing nodes, never changes `v`. New nodes start at the capacity they would
 * tend toward at the world's current time.
 */
export function migrateWorld(w: WorldState, cfg: WorldConfig = WORLD_CONFIG): WorldState {
  const from = w.ext?.layer ?? 0;
  const to = cfg.expansion.layer;
  if (from >= to) return addBuilding(w);
  const have = new Set(w.nodes.map((n) => n.id));
  const season = seasonAt(w.t, cfg);
  const ramp = abundanceRamp(w.t, cfg);
  const added: ResourceNode[] = [];
  for (let l = from + 1; l <= to; l++) {
    for (const n of generateExtras(w.seed, l, cfg).nodes) {
      if (have.has(n.id)) continue;
      added.push({ ...n, amount: effectiveCapacity(n, season, ramp) });
    }
  }
  return addBuilding({ ...w, nodes: [...w.nodes, ...added], ext: { layer: to } });
}

/** Slice B (decision 60) and C (decision 66): worlds saved before them get empty structures, plots and fauna records, once. */
function addBuilding(w: WorldState): WorldState {
  if (w.structures && w.plots && w.fauna) return w;
  return {
    ...w,
    structures: w.structures ?? [],
    plots: w.plots ?? [],
    fauna: w.fauna ?? { taken: [] },
  };
}
