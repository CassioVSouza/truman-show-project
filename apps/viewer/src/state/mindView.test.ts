import { describe, expect, it } from "vitest";
import {
  MIND_ZOOM_MAX,
  MIND_ZOOM_MIN,
  clampZoom,
  isDrag,
  panBy,
  viewTransform,
  zoomAt,
} from "./mindView";

describe("mindView", () => {
  it("pans by deltas", () => {
    expect(panBy({ x: 1, y: 2, k: 1 }, 10, -5)).toEqual({ x: 11, y: -3, k: 1 });
  });
  it("clamps zoom", () => {
    expect(clampZoom(100)).toBe(MIND_ZOOM_MAX);
    expect(clampZoom(0.001)).toBe(MIND_ZOOM_MIN);
    expect(clampZoom(NaN)).toBe(1);
    expect(zoomAt({ x: 0, y: 0, k: 3 }, 2, 0, 0).k).toBe(MIND_ZOOM_MAX);
  });
  it("keeps the anchor point fixed when zooming", () => {
    const v = { x: 20, y: 10, k: 1 };
    const z = zoomAt(v, 2, 100, 60);
    expect((100 - v.x) / v.k).toBeCloseTo((100 - z.x) / z.k);
    expect((60 - v.y) / v.k).toBeCloseTo((60 - z.y) / z.k);
  });
  it("tells a drag from a click", () => {
    expect(isDrag(1, 2)).toBe(false);
    expect(isDrag(6, 0)).toBe(true);
  });
  it("formats a transform", () => {
    expect(viewTransform({ x: 1, y: 2, k: 1 })).toBe("translate(1.00 2.00) scale(1.0000)");
  });
});
