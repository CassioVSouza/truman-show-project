import { describe, expect, test } from "vitest";
import { builtObjects, stageOf } from "./builtMap";

const e = (id: string, type: string, appearance: unknown) => ({ id, type, x: 1, z: 2, appearance });

describe("builtObjects", () => {
  test("maps structures with integrity and flags ruins", () => {
    const r = builtObjects([
      e("s1", "structure", { kind: "lean_to", integrity: 0.8 }),
      e("s2", "structure", { kind: "cairn", integrity: 0 }),
      e("s3", "structure", { kind: "unknown_kind", integrity: 1 }),
    ]);
    expect(r.structures.map((s) => [s.id, s.ruin])).toEqual([
      ["s1", false],
      ["s2", true],
    ]);
    expect(r.structures[0]).toMatchObject({ kind: "lean_to", x: 1, z: 2 });
  });
  test("maps plots to growth stages, dead plot is withered", () => {
    const r = builtObjects([
      e("p1", "plot", { crop: "roots", growth: 0.1, health: 1 }),
      e("p2", "plot", { crop: "herbs", growth: 0.6, health: 0.9 }),
      e("p3", "plot", { crop: "nuts", growth: 1, health: 1 }),
      e("p4", "plot", { crop: "berries", growth: 0.5, health: 0 }),
    ]);
    expect(r.plots.map((p) => p.stage)).toEqual(["young", "growing", "ripe", "withered"]);
  });
  test("ignores other entities and tolerates missing appearance", () => {
    const r = builtObjects([e("f", "fire", { state: "burning" }), e("p", "plot", null)]);
    expect(r.structures).toEqual([]);
    expect(r.plots[0]?.stage).toBe("young");
  });
  test("stage thresholds", () => {
    expect(stageOf(0.29, 1)).toBe("young");
    expect(stageOf(0.3, 1)).toBe("growing");
  });
});
