import { describe, expect, test } from "vitest";
import { generateMap } from "./map";
import { strHash } from "./rng";

// Decision 53: the expansion layer must never change the live base map. These hashes were taken from
// generateMap before the layer existed; a change here means the live Resident's world moved.
const GOLDEN: Record<number, string> = {
  1: "c2b707be-10231",
  7: "bda0d961-10231",
  42: "129be061-10229",
  1234567: "f1424d66-10250",
};

describe("base map regression", () => {
  for (const seed of Object.keys(GOLDEN).map(Number)) {
    test(`generateMap(${seed}) is byte-identical to the pre-expansion map`, () => {
      const json = JSON.stringify(generateMap(seed));
      const h = `${strHash(json).toString(16)}-${json.length}`;
      expect(h).toBe(GOLDEN[seed]);
    });
  }
});
