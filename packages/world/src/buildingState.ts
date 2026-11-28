// Slice B world state that changes with time: structures wear, plots grow. Pure; hourly steps only,
// so one long jump equals stepping minute by minute (same rule as resources.ts).
import { seasonAt, weatherAt, type Clock } from "./climate";
import { WORLD_CONFIG, type WorldConfig } from "./config";
import { dist } from "./map";
import type { Plot, Structure, Vec, WorldState } from "./types";

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** One hourly wear step evaluated at time `atT` (the hour that just ended is atT-1). */
export function decayStructures(
  list: Structure[],
  w: Clock,
  atT: number,
  cfg: WorldConfig = WORLD_CONFIG,
): Structure[] {
  const b = cfg.building;
  const wx = weatherAt(w, atT - 1, cfg);
  const exposure = 1 + b.decay.wind * wx.wind + b.decay.precip * wx.precip;
  return list.map((s) => {
    if (s.integrity <= 0) return s;
    const rate = b.structures[s.kind]?.decayPerHour ?? 0;
    if (rate <= 0) return s;
    return { ...s, integrity: Math.max(0, s.integrity - rate * exposure) };
  });
}

/** One hourly growth step for every plot at time `atT`. */
export function growPlots(
  list: Plot[],
  w: Clock,
  atT: number,
  cfg: WorldConfig = WORLD_CONFIG,
): Plot[] {
  const g = cfg.building.garden;
  const season = seasonAt(atT - 1, cfg);
  const wx = weatherAt(w, atT - 1, cfg);
  const rain = wx.kind === "rain" || wx.kind === "snow" ? wx.precip : 0;
  return list.map((p) => {
    const crop = cfg.building.crops[p.crop];
    if (!crop || p.health <= 0) return p;
    const care = clamp01(p.care - g.careDecayPerHour + rain * g.rainCare);
    const factor = g.careFloor + (1 - g.careFloor) * care;
    const growth =
      p.growth >= 1
        ? 1
        : Math.min(
            1,
            p.growth +
              crop.growthPerHour * crop.seasonGrowth[season] * (1 + crop.rainBoost * rain) * factor,
          );
    const loss = crop.frostLoss[season] + (care < g.neglectBelow ? g.neglectLoss : 0);
    let health = p.health;
    if (loss <= 0 && care >= g.healAbove) health = Math.min(1, health + g.heal);
    else health = Math.max(0, health - loss);
    return { ...p, care, growth, health };
  });
}

export const structuresOf = (w: WorldState): Structure[] => w.structures ?? [];
export const plotsOf = (w: WorldState): Plot[] => w.plots ?? [];

/** Best shelter quality (0..1) given by standing structures at `p`; 0 when none. */
export function structureShelter(w: WorldState, p: Vec, cfg: WorldConfig = WORLD_CONFIG): number {
  let best = 0;
  for (const s of structuresOf(w)) {
    const def = cfg.building.structures[s.kind];
    if (!def?.shelter || s.integrity <= 0) continue;
    if (dist(s, p) <= def.shelter.radius) best = Math.max(best, def.shelter.quality * s.integrity);
  }
  return best;
}

export type PlotStage = "young" | "growing" | "ripe" | "withered";
export function plotStage(p: Plot): PlotStage {
  if (p.health <= 0) return "withered";
  if (p.growth >= 1) return "ripe";
  return p.growth < 0.3 ? "young" : "growing";
}
