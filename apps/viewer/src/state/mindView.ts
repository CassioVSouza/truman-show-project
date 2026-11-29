// Pure pan/zoom math for the Mind map viewport (decision 75). No DOM, no state.
export interface MindView {
  x: number; // translation in px
  y: number;
  k: number; // scale
}

export const MIND_ZOOM_MIN = 0.3;
export const MIND_ZOOM_MAX = 3;
/** Pointer travel (px) before a press counts as a drag instead of a click. */
export const MIND_DRAG_THRESHOLD = 5;

export const MIND_VIEW_HOME: MindView = { x: 0, y: 0, k: 1 };

export function clampZoom(k: number): number {
  if (!Number.isFinite(k)) return 1;
  return Math.min(MIND_ZOOM_MAX, Math.max(MIND_ZOOM_MIN, k));
}

export function panBy(v: MindView, dx: number, dy: number): MindView {
  return { ...v, x: v.x + dx, y: v.y + dy };
}

/** Zoom by a factor, keeping the content point under (px, py) fixed on screen. */
export function zoomAt(v: MindView, factor: number, px: number, py: number): MindView {
  const k = clampZoom(v.k * factor);
  const ratio = k / v.k;
  return { k, x: px - (px - v.x) * ratio, y: py - (py - v.y) * ratio };
}

export function isDrag(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > MIND_DRAG_THRESHOLD;
}

export function viewTransform(v: MindView): string {
  return `translate(${v.x.toFixed(2)} ${v.y.toFixed(2)}) scale(${v.k.toFixed(4)})`;
}
