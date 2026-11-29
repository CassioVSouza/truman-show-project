// Mind map panel (decision 62): SVG graph of the Resident's current mind.
// Read-only; data comes from the public /api/log route (life category, per kind). Resident text is
// inserted as text nodes only. No hidden state, no LLM call.
import type { ViewerApiClient } from "../api/client";
import { t, toApiLang, type UiLang } from "../i18n";
import type { I18nKey } from "../i18n/en";
import {
  buildMindGraph,
  MIND_KINDS,
  type MindGraph,
  type MindKind,
  type MindNode,
} from "../state/mindGraph";
import {
  MIND_VIEW_HOME,
  type MindView,
  isDrag,
  panBy,
  viewTransform,
  zoomAt,
} from "../state/mindView";
import { clear, el } from "./dom";

const SVG_NS = "http://www.w3.org/2000/svg";
const FETCH_LIMIT: Record<MindKind, number> = {
  thought: 12,
  idea: 30,
  question: 30,
  goal: 20,
  belief: 30,
  lesson: 30,
};

const KIND_LABEL: Record<MindKind, I18nKey> = {
  thought: "mindKindThought",
  idea: "mindKindIdea",
  question: "mindKindQuestion",
  goal: "mindKindGoal",
  belief: "mindKindBelief",
  lesson: "mindKindLesson",
};

export const LANE_HEIGHT = 92;
export const COL_WIDTH = 150;
const MARGIN_X = 90;
const MARGIN_Y = 46;
const LABEL_CHARS = 20;

export interface PlacedNode extends MindNode {
  x: number;
  y: number;
}

/** Fixed layout (no randomness): one lane per kind, chronological columns inside the lane. */
export function layoutMind(graph: MindGraph): {
  nodes: PlacedNode[];
  width: number;
  height: number;
} {
  const counts = new Map<MindKind, number>();
  const nodes = graph.nodes.map((n) => {
    const lane = MIND_KINDS.indexOf(n.kind);
    const col = counts.get(n.kind) ?? 0;
    counts.set(n.kind, col + 1);
    // Stagger odd columns so neighbouring labels do not collide.
    const stagger = col % 2 === 1 ? 20 : 0;
    return { ...n, x: MARGIN_X + col * COL_WIDTH, y: MARGIN_Y + lane * LANE_HEIGHT + stagger };
  });
  const maxCol = Math.max(1, ...counts.values());
  return {
    nodes,
    width: MARGIN_X + maxCol * COL_WIDTH,
    height: MARGIN_Y * 2 + MIND_KINDS.length * LANE_HEIGHT - 30,
  };
}

function short(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > LABEL_CHARS ? `${one.slice(0, LABEL_CHARS - 1)}…` : one;
}

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** Click-and-drag pan, wheel/pinch zoom; a "mind-reset" event on the svg restores the view. */
function attachPanZoom(root: SVGSVGElement, content: SVGGElement): void {
  let view: MindView = { ...MIND_VIEW_HOME };
  const apply = (): void => content.setAttribute("transform", viewTransform(view));
  const pointers = new Map<number, { x: number; y: number }>();
  let dragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let pinchDist = 0;
  apply();

  const local = (ev: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = root.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  };
  const dist = (): number => {
    const [a, b] = [...pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  root.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    pointers.set(ev.pointerId, local(ev));
    if (pointers.size === 1) {
      startX = ev.clientX;
      startY = ev.clientY;
      moved = false;
    } else if (pointers.size === 2) {
      pinchDist = dist();
      moved = true;
    }
  });
  root.addEventListener("pointermove", (ev) => {
    const prev = pointers.get(ev.pointerId);
    if (!prev) return;
    const cur = local(ev);
    pointers.set(ev.pointerId, cur);
    if (pointers.size >= 2) {
      const d = dist();
      const [a, b] = [...pointers.values()];
      if (a && b && pinchDist > 0 && d > 0) {
        view = zoomAt(view, d / pinchDist, (a.x + b.x) / 2, (a.y + b.y) / 2);
        apply();
      }
      pinchDist = d;
      return;
    }
    if (!moved && !isDrag(ev.clientX - startX, ev.clientY - startY)) return;
    if (!dragging) {
      dragging = true;
      moved = true;
      root.classList.add("is-panning");
      try {
        root.setPointerCapture(ev.pointerId);
      } catch {
        /* pointer already gone */
      }
    }
    view = panBy(view, cur.x - prev.x, cur.y - prev.y);
    apply();
  });
  const end = (ev: PointerEvent): void => {
    pointers.delete(ev.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    if (pointers.size === 0) {
      dragging = false;
      root.classList.remove("is-panning");
    }
  };
  root.addEventListener("pointerup", end);
  root.addEventListener("pointercancel", end);
  // A drag or pinch must not open a node: swallow the click that follows it.
  root.addEventListener(
    "click",
    (ev) => {
      if (moved) {
        ev.stopPropagation();
        ev.preventDefault();
        moved = false;
      }
    },
    true,
  );
  root.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      const p = local(ev);
      view = zoomAt(view, Math.exp(-ev.deltaY * 0.0015), p.x, p.y);
      apply();
    },
    { passive: false },
  );
  root.addEventListener("mind-reset", () => {
    view = { ...MIND_VIEW_HOME };
    apply();
  });
}

export function renderMindSvg(
  graph: MindGraph,
  lang: UiLang,
  textFor: (n: MindNode) => string,
  onOpen: (entryId: number) => void,
): SVGSVGElement {
  const { nodes } = layoutMind(graph);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const root = svg("svg", {
    class: "mind-svg",
    width: "100%",
    height: "100%",
    role: "group",
    "aria-label": t(lang, "navMind"),
  });
  const content = svg("g", { class: "mind-content" });
  root.appendChild(content);

  MIND_KINDS.forEach((kind, lane) => {
    const label = svg("text", {
      class: "mind-lane-label",
      x: 8,
      y: MARGIN_Y + lane * LANE_HEIGHT + 4,
    });
    label.textContent = t(lang, KIND_LABEL[kind]);
    content.appendChild(label);
  });

  for (const e of graph.edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b) continue;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2 - 18;
    content.appendChild(
      svg("path", {
        class: `mind-edge mind-edge-${e.type}`,
        d: `M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`,
        opacity: Math.min(a.weight, b.weight).toFixed(2),
      }),
    );
  }

  for (const n of nodes) {
    const g = svg("g", {
      class: `mind-node mind-node-${n.kind}${n.dimmed ? " is-dimmed" : ""}`,
      tabindex: 0,
      role: "button",
      opacity: n.weight.toFixed(2),
      "data-entry-id": n.id,
    });
    const full = textFor(n);
    const title = svg("title", {});
    title.textContent = full;
    g.appendChild(title);
    g.appendChild(svg("circle", { cx: n.x, cy: n.y, r: 7 + Math.round(n.weight * 7) }));
    const text = svg("text", { x: n.x, y: n.y + 28, "text-anchor": "middle" });
    text.textContent = short(full);
    g.appendChild(text);
    g.addEventListener("click", () => onOpen(n.id));
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        onOpen(n.id);
      }
    });
    content.appendChild(g);
  }
  attachPanZoom(root, content);
  return root;
}

export async function renderMindTab(
  container: HTMLElement,
  api: ViewerApiClient,
  lang: UiLang,
  onInspectContext: (entryId: number) => void,
): Promise<void> {
  clear(container);
  container.appendChild(el("p", { class: "muted-note" }, t(lang, "loading")));

  const results = await Promise.all(
    MIND_KINDS.map((kind) =>
      api.getLog({ kind, category: "life", limit: FETCH_LIMIT[kind], lang: toApiLang(lang) }),
    ),
  );
  clear(container);
  const items = results.flatMap((r) => r.items);
  const translated = new Map<number, string>();
  for (const it of items) if (lang !== "en" && it.translated) translated.set(it.id, it.translated);
  const graph = buildMindGraph(items);

  if (graph.nodes.length === 0) {
    const failed = results.every((r) => r.error);
    container.appendChild(
      el("p", { class: "muted-note" }, t(lang, failed ? "errorLoad" : "mindEmpty")),
    );
    return;
  }

  container.appendChild(el("p", { class: "muted-note" }, t(lang, "mindIntro")));
  container.appendChild(
    el(
      "div",
      { class: "mind-legend" },
      el("span", { class: "mind-legend-item mind-edge-caused_by" }, t(lang, "mindEdgeCaused")),
      el("span", { class: "mind-legend-item mind-edge-origin" }, t(lang, "mindEdgeOrigin")),
      el("span", { class: "mind-legend-item mind-edge-shared_words" }, t(lang, "mindEdgeWords")),
      el("span", { class: "mind-legend-item is-dimmed" }, t(lang, "mindDimmedNote")),
    ),
  );
  const viewport = el("div", { class: "mind-viewport" });
  const mindSvg = renderMindSvg(
    graph,
    lang,
    (n) => translated.get(n.id) ?? n.text,
    onInspectContext,
  );
  const reset = el(
    "button",
    { class: "mind-reset", title: t(lang, "mindResetView") },
    t(lang, "mindResetView"),
  );
  reset.type = "button";
  reset.addEventListener("click", () => mindSvg.dispatchEvent(new Event("mind-reset")));
  viewport.appendChild(mindSvg);
  viewport.appendChild(reset);
  container.appendChild(viewport);
  container.appendChild(el("p", { class: "muted-note" }, t(lang, "mindOpenHint")));
}
