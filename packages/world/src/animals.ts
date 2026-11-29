// Animals and ecology (decisions 52, 53, 66; world slice C). Animals are a deterministic function of
// (seed, hour block, ground cell, season, time of day, habitat, cover); there is no per-animal state
// to step, so catch-up equals stepping by construction. The only saved state is `WorldState.fauna`:
// short-lived records of animals the Resident took or startled. Nothing here is scripted: no goals,
// no planned encounters, no story. Everything is rates; tune numbers in `ANIMALS`.
import { seasonAt, timeOfDay } from "./climate";
import { WORLD_CONFIG, type WorldConfig } from "./config";
import { CANOPY_KINDS } from "./expansion";
import { placesOf } from "./extras";
import { fireState } from "./fire";
import { dist, generateMap, insideCabin, nearestOnPolyline } from "./map";
import { rand01, strHash } from "./rng";
import type { SpeciesDef } from "./animalDefs";
import type { Vec, WorldState } from "./types";

import { ANIMALS } from "./animalDefs";
export { ANIMALS };
export const SPECIES_IDS = Object.keys(ANIMALS.species);
const STREAM = 6100;
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const round2 = (n: number): number => Math.round(n * 100) / 100;

export interface Sighting {
  id: string; // stable for (species, cell, block)
  species: string;
  x: number;
  z: number;
  block: number;
  /** Minute at which this animal's block ends (gone or redrawn after that). */
  until: number;
}

type Fauna = NonNullable<WorldState["fauna"]>;
export const faunaOf = (w: WorldState): Fauna => w.fauna ?? { taken: [] };
export const speciesDef = (id: string): SpeciesDef | undefined =>
  (ANIMALS.species as Record<string, SpeciesDef>)[id];

const blockOf = (t: number, cfg: WorldConfig): number => Math.floor(t / cfg.animals.blockMinutes);

function coverAround(w: WorldState, p: Vec, cfg: WorldConfig): number {
  const a = cfg.animals;
  let n = 0;
  for (const nd of w.nodes) {
    if (CANOPY_KINDS.includes(nd.kind) && dist(nd, p) <= a.coverRadius) n++;
  }
  return clamp01(n / a.coverFull);
}

function waterEdgeDist(w: WorldState, p: Vec, cfg: WorldConfig): number {
  const map = generateMap(w.seed, cfg);
  let d = Math.max(0, dist(p, nearestOnPolyline(p, map.river)) - map.riverWidth / 2);
  d = Math.min(d, Math.max(0, dist(p, map.pool) - map.pool.radius));
  for (const pl of placesOf(w, cfg))
    if (pl.type === "pond") d = Math.min(d, Math.max(0, dist(p, pl) - pl.radius));
  return d;
}

function onWater(w: WorldState, p: Vec, cfg: WorldConfig): boolean {
  const map = generateMap(w.seed, cfg);
  if (dist(p, nearestOnPolyline(p, map.river)) <= map.riverWidth / 2) return true;
  if (dist(p, map.pool) <= map.pool.radius) return true;
  return placesOf(w, cfg).some((pl) => pl.type === "pond" && dist(p, pl) <= pl.radius);
}

function placeWeight(w: WorldState, p: Vec, d: SpeciesDef, cfg: WorldConfig): number {
  let best = 0;
  let inPlace = false;
  for (const pl of placesOf(w, cfg)) {
    const edge = pl.type === "pond" || pl.type === "marsh" ? 6 : 0;
    if (dist(p, pl) > pl.radius + edge) continue;
    inPlace = true;
    const v = d.habitat.places[pl.type];
    if (v !== undefined) best = Math.max(best, v);
  }
  return best > 0 ? best : inPlace ? 0 : d.habitat.open;
}

/**
 * Animals in the ground cells touching the circle (`centre`, `radius`) during the hour block that
 * contains `t`. Pure and stateless: the same arguments always give the same animals.
 */
export function animalsNear(
  w: WorldState,
  centre: Vec,
  radius: number,
  t: number = w.t,
  cfg: WorldConfig = WORLD_CONFIG,
  only?: readonly string[],
): Sighting[] {
  const a = cfg.animals;
  const block = blockOf(t, cfg);
  const blockStart = block * a.blockMinutes;
  const mid = blockStart + a.blockMinutes / 2;
  const season = seasonAt(mid, cfg);
  const tod = timeOfDay(w, mid, cfg);
  const map = generateMap(w.seed, cfg);
  const taken = faunaOf(w).taken;
  const cx0 = Math.floor((centre.x - radius) / a.cell);
  const cx1 = Math.floor((centre.x + radius) / a.cell);
  const cz0 = Math.floor((centre.z - radius) / a.cell);
  const cz1 = Math.floor((centre.z + radius) / a.cell);
  const burning = w.fires.filter((f) => fireState(f, mid, cfg) !== "out");
  const out: Sighting[] = [];
  for (const [sid, d] of Object.entries(a.species) as [string, SpeciesDef][]) {
    if (only && !only.includes(sid)) continue;
    const sIdx = strHash(sid);
    const base = d.density * d.season[season] * d.tod[tod];
    if (base <= 0) continue;
    const kills = taken.filter(
      (k) => k.kill && k.species === sid && blockStart - k.at <= a.pressureHours * 60,
    );
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const u = rand01(w.seed, STREAM, sIdx, cx, cz, block);
        if (u >= base * a.densityCeiling) continue;
        const p = {
          x: (cx + rand01(w.seed, STREAM + 1, sIdx, cx, cz, block)) * a.cell,
          z: (cz + rand01(w.seed, STREAM + 2, sIdx, cx, cz, block)) * a.cell,
        };
        if (dist(p, centre) > radius) continue;
        if (Math.hypot(p.x, p.z) > map.radius - a.edgeMargin) continue;
        if (insideCabin(map, p)) continue;
        if (d.habitat.water ? waterEdgeDist(w, p, cfg) > a.waterEdge : onWater(w, p, cfg)) continue;
        let f = placeWeight(w, p, d, cfg);
        if (d.habitat.water) f = Math.max(f, 0.3);
        if (f <= 0) continue;
        if (d.fireShy && burning.some((fi) => dist(fi, p) <= (d.fireShy as number))) continue;
        f *= Math.pow(a.pressure, kills.filter((k) => dist(k, p) <= a.pressureRadius).length);
        if (u >= base * f) continue;
        const cover = d.coverBase + (1 - d.coverBase) * coverAround(w, p, cfg);
        if (u >= base * f * cover) continue;
        const id = `${sid}:${cx}:${cz}:${block}`;
        if (taken.some((k) => k.id === id)) continue;
        out.push({
          id,
          species: sid,
          x: round2(p.x),
          z: round2(p.z),
          block,
          until: blockStart + a.blockMinutes,
        });
      }
    }
  }
  return out;
}

/** The species whose words appear in free text (longest word wins). */
export function matchSpecies(target: string, cfg: WorldConfig = WORLD_CONFIG): string | undefined {
  const t = target.toLowerCase();
  let best: string | undefined;
  let score = 0;
  for (const [id, d] of Object.entries(cfg.animals.species) as [string, SpeciesDef][]) {
    for (const word of d.words) {
      if (new RegExp(`\\b${word}\\b`).test(t) && word.length > score) {
        best = id;
        score = word.length;
      }
    }
  }
  return best;
}

export interface AnimalHazard {
  t: number;
  species: string;
  wound: { type: "bite"; location: string; severity: number };
  text: string;
}

/**
 * Hazard from animals over [fromT, toT) for someone at `pos`, or at `pos(t)` when the position
 * changes over the span (a walk); each bite moment uses the position valid at that moment. Pure and deterministic; the caller
 * (organism tick) applies the wound through its existing injury mechanics and shows `text`.
 * Works hour block by hour block, so a long gap equals stepping. `asleep`, `indoors` and
 * `shelterQuality` come from the caller. Protection comes only from real things: a burning fire,
 * built or natural cover, the cabin walls.
 */
export function animalHazard(
  w: WorldState,
  pos: Vec | ((t: number) => Vec),
  fromT: number,
  toT: number,
  ctx: { asleep?: boolean; indoors?: boolean; shelterQuality?: number } = {},
  cfg: WorldConfig = WORLD_CONFIG,
): AnimalHazard[] {
  const out: AnimalHazard[] = [];
  if (ctx.indoors || toT <= fromT) return out;
  const a = cfg.animals;
  const hazardous = (Object.entries(a.species) as [string, SpeciesDef][]).filter(
    ([, d]) => d.hazard,
  );
  for (let b = blockOf(fromT, cfg); b * a.blockMinutes < toT; b++) {
    const bs = b * a.blockMinutes;
    for (const [sid, d] of hazardous) {
      const hz = d.hazard!;
      const sIdx = strHash(sid);
      // The outcome is a pure function of the block: one bite decision and one timestamp per
      // (block, species), kept only if the timestamp lies in [fromT, toT). Slicing cannot change it.
      const t = bs + Math.floor(rand01(w.seed, STREAM + 6, sIdx, b) * a.blockMinutes);
      if (t < fromT || t >= toT) continue;
      const at = typeof pos === "function" ? pos(t) : pos;
      const near = animalsNear(w, at, hz.radius, bs + 1, cfg, [sid]);
      if (near.length === 0) continue;
      const lit = w.fires.some(
        (f) => fireState(f, t, cfg) !== "out" && dist(f, at) <= cfg.perception.fireLightRadius,
      );
      let chance = hz.perHour * (ctx.asleep ? hz.asleepFactor : 1);
      if (lit) chance *= hz.fireFactor;
      chance *= 1 - clamp01((ctx.shelterQuality ?? 0) * hz.shelterFactor);
      if (rand01(w.seed, STREAM + 3, sIdx, b, strHash((near[0] as Sighting).id)) >= chance)
        continue;
      const sev =
        hz.severity[0] + rand01(w.seed, STREAM + 4, sIdx, b) * (hz.severity[1] - hz.severity[0]);
      const loc = hz.locations[
        Math.floor(rand01(w.seed, STREAM + 5, sIdx, b) * hz.locations.length)
      ] as string;
      out.push({
        t,
        species: sid,
        wound: { type: "bite", location: loc, severity: round2(sev) },
        text: hz.text,
      });
    }
  }
  return out;
}

/** Hourly upkeep: forget records that no longer matter. Pure. */
export function pruneFauna(f: Fauna, atT: number, cfg: WorldConfig = WORLD_CONFIG): Fauna {
  const keep = f.taken.filter((k) =>
    k.kill ? atT - k.at <= cfg.animals.pressureHours * 60 : k.until > atT,
  );
  return keep.length === f.taken.length ? f : { taken: keep };
}
