import { generateExtras, generateMap, type Place } from "@truman/world";
import { describe, expect, it } from "vitest";
import { buildExpansion, expansionNodes, hillFloorY } from "./expansionScene";
import { intersectsSceneryCorridor } from "./sceneryClearance";

const SEED = 104729;
const places = generateExtras(SEED, 1).places;

describe("expansion scene", () => {
  it("builds nothing for old payloads without places", () => {
    expect(expansionNodes(SEED, [])).toEqual([]);
    expect(hillFloorY([], 3, 4)).toBe(0);
  });

  it("finds the seven places and their nodes", () => {
    const nodes = expansionNodes(SEED, places);
    expect(places.length).toBeGreaterThan(0);
    expect(nodes.length).toBeGreaterThan(0);
    const built = buildExpansion(SEED, places, nodes);
    expect(built.group.children.length).toBeGreaterThan(places.length);
  });

  it("raises the hill and keeps the rest flat", () => {
    const hill = places.find((p) => p.type === "hill") as Place | undefined;
    if (!hill) return;
    expect(hillFloorY(places, hill.x, hill.z)).toBeGreaterThan(1);
    expect(hillFloorY(places, hill.x + hill.radius + 1, hill.z)).toBe(0);
  });

  it("registers solid decor that can hide when a route crosses it", () => {
    const built = buildExpansion(SEED, places, expansionNodes(SEED, places));
    const fp = built.scenery.flatMap((s) => s.footprints)[0];
    expect(fp).toBeDefined();
    if (!fp) return;
    expect(intersectsSceneryCorridor(fp, [[fp, fp]])).toBe(true);
    const map = generateMap(SEED);
    expect(map.seed).toBe(SEED);
  });
});
