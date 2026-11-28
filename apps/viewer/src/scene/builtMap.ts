// Pure mapping from the published snapshot entities to drawable built things (decision 64).
// Convention (to be published by the Worker snapshot, see report): entity type "structure" with
// appearance { kind, integrity } and type "plot" with appearance { crop, growth, health }.
// Only what is visible is used: care and other hidden plot state are never read.
import type { Snapshot } from "@truman/contracts";

export type StructureKind = "lean_to" | "windbreak" | "cairn";
export type PlotStage = "young" | "growing" | "ripe" | "withered";

export interface BuiltStructure {
  id: string;
  kind: StructureKind;
  x: number;
  z: number;
  /** 0..1; 0 is a ruin drawn visibly worn. */
  integrity: number;
  ruin: boolean;
}
export interface BuiltPlot {
  id: string;
  crop: string;
  x: number;
  z: number;
  stage: PlotStage;
}
export interface BuiltObjects {
  structures: BuiltStructure[];
  plots: BuiltPlot[];
}

const KINDS: readonly string[] = ["lean_to", "windbreak", "cairn"];
const num = (v: unknown, d: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : d;

/** Same thresholds as plotStage in @truman/world. */
export function stageOf(growth: number, health: number): PlotStage {
  if (health <= 0) return "withered";
  if (growth >= 1) return "ripe";
  return growth < 0.3 ? "young" : "growing";
}

export function builtObjects(entities: Snapshot["world"]["entities"]): BuiltObjects {
  const out: BuiltObjects = { structures: [], plots: [] };
  for (const e of entities) {
    const a = (e.appearance ?? {}) as Record<string, unknown>;
    if (e.type === "structure") {
      const kind = typeof a.kind === "string" && KINDS.includes(a.kind) ? a.kind : null;
      if (!kind) continue;
      const integrity = Math.min(1, Math.max(0, num(a.integrity, 1)));
      out.structures.push({
        id: e.id,
        kind: kind as StructureKind,
        x: e.x,
        z: e.z,
        integrity,
        ruin: integrity <= 0,
      });
    } else if (e.type === "plot") {
      out.plots.push({
        id: e.id,
        crop: typeof a.crop === "string" ? a.crop : "roots",
        x: e.x,
        z: e.z,
        stage: stageOf(Math.max(0, num(a.growth, 0)), num(a.health, 1)),
      });
    }
  }
  return out;
}
