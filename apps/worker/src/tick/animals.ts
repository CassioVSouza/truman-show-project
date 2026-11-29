// Decision 66 (world slice C): wire animals into the tick. Wolf danger exists only through `animalHazard`
// (pure, deterministic, from the world package); here the wounds go through the body's own `addWound`.
import {
  addWound,
  DEFAULT_BODY_CONFIG,
  type BodyState,
  type ReflexEvent,
  type WakeRequest,
} from "@truman/body";
import { animalHazard, environmentAt, type WorldState } from "@truman/world";
import { isoAt, type AnimalEvent, type MindState } from "./state";
import type { TickLog, TickRows } from "./ports";

/** A wound reported by the world (hazard or hunt facts), applied via the existing injury path. */
export interface WoundIn {
  type: "bite";
  location: string;
  severity: number;
}

/** Pure: clone the body, add the wound, return the new body plus the reflex events and wake requests. */
export function applyWound(
  body: BodyState,
  wound: WoundIn,
): { body: BodyState; id: number; events: ReflexEvent[]; wake: WakeRequest[] } {
  const next = structuredClone(body);
  const events: ReflexEvent[] = [];
  const wake: WakeRequest[] = [];
  const w = addWound(next, wound, DEFAULT_BODY_CONFIG, events, wake);
  return { body: next, id: w.id, events, wake };
}

/** Reads hunt facts (`wound_type`, `wound_location`, `wound_severity`) back into a wound, if any. */
export function woundFromFacts(f: Record<string, unknown>): WoundIn | null {
  if (f["wound_type"] !== "bite") return null;
  if (typeof f["wound_location"] !== "string" || typeof f["wound_severity"] !== "number")
    return null;
  return { type: "bite", location: f["wound_location"], severity: f["wound_severity"] };
}

/**
 * Hazard animals over [from, to) at the Resident's position. `world` is the world as it stood at `from`
 * (so fires still burn). Pure; returns the new mind, wake requests and the sentences for the Resident.
 * `notice` false means the caller folds the sentences into an action result instead of `noticed`.
 */
export function animalStep(
  m: MindState,
  world: WorldState,
  from: number,
  to: number,
  asleep: boolean,
  notice: boolean,
  posAt?: (t: number) => { x: number; z: number },
): { mind: MindState; wake: WakeRequest[]; events: ReflexEvent[]; texts: string[] } {
  const none = {
    mind: m,
    wake: [] as WakeRequest[],
    events: [] as ReflexEvent[],
    texts: [] as string[],
  };
  if (!m.body.alive || to <= from) return none;
  const env = environmentAt(world, m.pos);
  const hits = animalHazard(world, posAt ?? m.pos, from, to, {
    asleep,
    indoors: env.shelter === "cabin",
    shelterQuality: env.shelter_quality,
  });
  if (!hits.length) return none;
  let body = m.body;
  const wake: WakeRequest[] = [];
  const events: ReflexEvent[] = [];
  const logged: AnimalEvent[] = [];
  for (const h of hits) {
    if (!body.alive) break;
    const r = applyWound(body, h.wound);
    body = r.body;
    events.push(...r.events);
    wake.push(...r.wake);
    logged.push({
      t: h.t,
      wound_id: r.id,
      type: h.wound.type,
      location: h.wound.location,
      text: h.text,
    });
  }
  const texts = logged.map((x) => x.text);
  return {
    mind: {
      ...m,
      body,
      animal_events: [...(m.animal_events ?? []), ...logged],
      ...(notice ? { noticed: [...(m.noticed ?? []), ...texts].slice(-6) } : {}),
    },
    wake,
    events,
    texts,
  };
}

/** Writes pending animal injuries to the append-only log and the events table, then clears them. */
export function drainAnimalEvents(m: MindState, log: TickLog, sink: TickRows): MindState {
  const list = m.animal_events ?? [];
  if (!list.length) return m;
  for (const e of list) {
    // a hunt wound already has its sentence in the action's perception row; only the event is added
    const ref = e.text
      ? log.add({
          kind: "perception",
          text: e.text,
          data: { wound_id: e.wound_id, type: e.type, location: e.location, t: e.t },
        })
      : undefined;
    sink.event({
      v: 1,
      actor: "resident",
      kind: "injury",
      t_start: isoAt(m, e.t),
      t_end: isoAt(m, e.t),
      data: { wound_id: e.wound_id, type: e.type, location: e.location },
      ...(ref ? { log_ref: ref } : {}),
    });
  }
  return { ...m, animal_events: [] };
}
