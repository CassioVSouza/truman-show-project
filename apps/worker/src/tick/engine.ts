// Deterministic consequences of an action (doc 02 step 9): world effect -> body effect -> clocks in sync.
// Everything here is engine truth; the Resident only receives `text` (plain words, no numbers).
import type { z } from "zod";
import type { Action } from "@truman/contracts";
import {
  advance,
  advanceInventory,
  boilWater,
  chop,
  cook,
  dist,
  drink,
  eat,
  environmentAt,
  fish,
  gather,
  lookAt,
  makeFire,
  mapOf,
  moveTo,
  perceive,
  repairShelter,
  craft,
  repair,
  build,
  plant,
  tendPlot,
  positionAlong,
  recoverWalkPosition,
  restHeading,
  restSpot,
  tendFire,
  useItem,
  wear,
  walkMapOf,
  type ActionResult as WorldResult,
  type Actor,
  type Facts,
} from "@truman/world";
import {
  advanceBody,
  bodyEnvironmentFromWorld,
  catchUp,
  performAction,
  wakeReason,
  type BodyAction,
  type ReflexEvent,
  type WakeRequest,
} from "@truman/body";
import { renderReflexEvents, type RoutineEvent } from "@truman/organism";
import type { Tools, ToolOutcome } from "../tools";
import { changedFires, fireAdvanceEvents } from "./fire-events";
import { isoAt, type MindState } from "./state";
import { animalStep, applyWound, woundFromFacts } from "./animals";

type ActionT = z.infer<typeof Action>;

export interface ViewerEvent {
  kind: string;
  t_start: string;
  t_end: string;
  data: Record<string, unknown>;
}

export interface ExecOutcome {
  ok: boolean;
  /** Resident-facing plain words for what followed. */
  text: string;
  minutes: number;
  facts: Facts;
  reflex: ReflexEvent[];
  wake: WakeRequest[];
  interrupted: string | null;
  tool: { name: "web_search" | "read_page"; input: string; outcome: ToolOutcome } | null;
  /** Rule-table appraisal key for routine events. */
  routine: RoutineEvent;
  /** True when the Interpreter should look at it (a tool result, or a close look that revealed something). */
  meaningful: boolean;
  stimulus: string;
  viewer: ViewerEvent[];
  died: boolean;
  /** Habituation key. */
  key: string;
}

export interface Allow {
  search: boolean;
  fetch: boolean;
  /** Names on the menu this tick; anything else is a failed attempt. */
  menu: ReadonlySet<string>;
}

function nearStation(m: MindState, p: { x: number; z: number }): MindState["station"] {
  const st = mapOf(m.world).stations;
  let best: MindState["station"] = null;
  let bd = 2.5;
  for (const [id, at] of Object.entries(st)) {
    const d = dist(p, at);
    if (d < bd) {
      bd = d;
      best = id as MindState["station"];
    }
  }
  return best;
}

/** Correct a persisted solid overlap before the next active tick reads the position. */
export function recoverResidentPosition(mind: MindState): MindState {
  if (!mind.body.alive) return mind;
  const p = recoverWalkPosition(walkMapOf(mind.world), mind.pos);
  if (!p || p === mind.pos) return mind;
  return { ...mind, pos: { ...p, heading: mind.pos.heading }, station: nearStation(mind, p) };
}

/** Awake (or asleep when `sleep` and sleepy), quietly idle for `minutes`. Chunked so conditions can change. */
export function idleFor(
  m: MindState,
  minutes: number,
  sleep = false,
): { mind: MindState; reflex: ReflexEvent[]; wake: WakeRequest[] } {
  let mind = m;
  const reflex: ReflexEvent[] = [];
  const wake: WakeRequest[] = [];
  const coarse = minutes > 240;
  const chunk = coarse ? 120 : 60;
  let left = minutes;
  while (left > 1e-6 && mind.body.alive) {
    const seg = Math.min(left, chunk);
    const from = mind.world.t;
    const env = bodyEnvironmentFromWorld(environmentAt(mind.world, mind.pos));
    let body = mind.body;
    if (sleep && body.sleep_pressure > 0.5 && restHeading(mind.world, mind.pos) !== undefined) {
      const r = performAction(body, { type: "sleep", minutes: seg }, env, mind.skills);
      if (r.state.t - from > 1e-6) {
        body = r.state;
        reflex.push(...r.events);
        wake.push(...r.wake);
      }
    }
    if (body.t - from < 1e-6) {
      const act = { asleep: false, effort: 1 };
      const r = coarse ? catchUp(body, env, act, seg) : advanceBody(body, env, act, seg);
      body = r.state;
      reflex.push(...r.events);
      wake.push(...r.wake);
    }
    // Keep the minimum step within the remaining catch-up so it cannot leave the world ahead of the tick.
    const to = Math.max(body.t, from + Math.min(left, 1e-3));
    // Animals over the span, from the world as it stood at `from` (decision 66). Asleep when the body slept.
    const hz = animalStep({ ...mind, body }, mind.world, from, to, body.asleep === true, true);
    body = hz.mind.body;
    reflex.push(...hz.events);
    wake.push(...hz.wake);
    const world = advance(mind.world, to);
    mind = {
      ...hz.mind,
      body,
      world,
      inventory: advanceInventory(mind.inventory, world, from, to),
    };
    left -= to - from;
  }
  return { mind, reflex, wake };
}

interface Plan {
  r: WorldResult | null;
  body: BodyAction;
  text: string;
  minutes: number;
  ok: boolean;
  facts: Facts;
  routine: RoutineEvent;
  restPlacement?: { on_bed: boolean; heading: number };
}

const fail = (text: string, minutes = 1): Plan => ({
  r: null,
  body: { type: "rest", minutes },
  text,
  minutes,
  ok: false,
  facts: {},
  routine: "action_failed",
});

function fromWorld(r: WorldResult, kind: string, ok: RoutineEvent): Plan {
  const mins = Math.max(1, r.minutes);
  const f = r.facts;
  if (!r.ok)
    return {
      r,
      // a hunt that came to nothing still cost effort and taught something (decision 66)
      body:
        typeof f["hunted"] === "string"
          ? { type: "work", kind: "hunt", minutes: mins, effort: 1.8, skill: "hunting" }
          : { type: "rest", minutes: mins },
      text: r.text,
      minutes: mins,
      ok: false,
      facts: f,
      routine: "action_failed",
    };
  let body: BodyAction;
  switch (kind) {
    case "eat":
      body = {
        type: "eat",
        satiety: Number(f.satiety ?? 0),
        reserve: Number(f.reserve ?? 0),
        hydration: Number(f.hydration ?? 0),
        toxic: Number(f.toxic ?? 0),
        minutes: mins,
      };
      break;
    case "drink":
      body = {
        type: "drink",
        hydration: Number(f.hydration ?? 0),
        contamination: Number(f.contamination ?? 0),
        boiled: !!f.boiled,
        minutes: mins,
      };
      break;
    case "make_fire":
    case "tend_fire":
    case "boil_water":
    case "cook":
      body = {
        type: "handle_fire",
        minutes: mins,
        burnRisk: Number(f.burn_risk ?? 0.08),
        skill: kind === "make_fire" ? "fire_making" : "fire_tending",
      };
      break;
    case "wear":
      body = { type: "wear", insulationDelta: Number(f.insulationDelta ?? 0) };
      break;
    case "chop":
      body = {
        type: "work",
        kind: "chop",
        minutes: mins,
        effort: 2.5,
        injuryRisk: 0.12,
        skill: "woodcutting",
      };
      break;
    case "gather":
    case "fish":
      body = {
        type: "work",
        kind,
        minutes: mins,
        effort: 1.8,
        injuryRisk: 0.04,
        skill: typeof f.skill === "string" ? f.skill : undefined,
      };
      break;
    case "craft":
    case "repair":
    case "build":
    case "plant":
    case "tend_plot":
      body = {
        type: "work",
        kind,
        minutes: mins,
        effort: typeof f.effort === "number" ? f.effort : 1.5,
        skill: typeof f.skill === "string" ? f.skill : undefined,
      };
      break;
    default:
      body = { type: "work", kind, minutes: mins, effort: 1.5 };
  }
  return { r, body, text: r.text, minutes: mins, ok: true, facts: f, routine: ok };
}

function plan(m: MindState, a: Actor, action: ActionT): Plan {
  const w = m.world;
  switch (action.type) {
    case "think":
      return {
        r: null,
        body: { type: "rest", minutes: 3 },
        text: "You think.",
        minutes: 3,
        ok: true,
        facts: {},
        routine: "quiet",
      };
    case "look_at": {
      const text = lookAt(w, m.pos, action.target);
      return {
        r: null,
        body: { type: "rest", minutes: 2 },
        text,
        minutes: 2,
        ok: true,
        facts: {},
        routine: "quiet",
      };
    }
    case "write_journal": {
      const mins = Math.min(30, 3 + Math.ceil(action.text.length / 80));
      return {
        r: null,
        body: { type: "rest", minutes: mins },
        text: "You write in your journal.",
        minutes: mins,
        ok: true,
        facts: {},
        routine: "quiet",
      };
    }
    case "write_note":
    case "draw_map":
    case "write_unsent": {
      const mins = Math.min(40, 3 + Math.ceil(action.text.length / 80));
      const what =
        action.type === "draw_map"
          ? "You draw on a page."
          : action.type === "write_unsent"
            ? "You write, and keep it to yourself."
            : "You write a note.";
      return {
        r: null,
        body: { type: "rest", minutes: mins },
        text: what,
        minutes: mins,
        ok: true,
        facts: {},
        routine: "quiet",
      };
    }
    case "web_search":
    case "read_page":
      return {
        r: null,
        body: { type: "rest", minutes: 4 },
        text: "You use the terminal.",
        minutes: 4,
        ok: true,
        facts: {},
        routine: "quiet",
      };
    case "move_to": {
      const r = moveTo(w, a, action.station);
      return fromWorld(r, "move_to", "walk");
    }
    case "rest": {
      const heading = restHeading(w, m.pos);
      if (heading === undefined) return fail("There is no room to lie down here.");
      const site = restSpot(w, m.pos);
      const env = environmentAt(w, m.pos);
      const minutes = action.hours * 60;
      const sleeps =
        env.time_of_day === "night" || m.body.sleep_pressure >= 0.35 || m.body.stamina < 60;
      const place = site.on_bed
        ? "on the bed in the cabin"
        : site.shelter === "cabin"
          ? "on the cabin floor"
          : site.shelter === "canopy"
            ? "on the ground beneath the trees"
            : "on the open ground";
      return {
        r: null,
        body: sleeps ? { type: "sleep", minutes } : { type: "rest", minutes },
        text: sleeps ? `You sleep ${place}.` : `You rest ${place}.`,
        minutes,
        ok: true,
        facts: { slept: sleeps, shelter: site.shelter, on_bed: site.on_bed },
        routine: sleeps ? "sleep" : "rest",
        restPlacement: { on_bed: site.on_bed, heading },
      };
    }
    case "eat":
      return fromWorld(eat(w, a, action.item), "eat", "eat");
    case "drink":
      return fromWorld(drink(w, a, action.source), "drink", "drink");
    case "gather":
      return fromWorld(gather(w, a, action.target, action.minutes), "gather", "action_succeeded");
    case "chop":
      return fromWorld(chop(w, a, action.target), "chop", "action_succeeded");
    case "fish":
      return fromWorld(fish(w, a), "fish", "action_succeeded");
    case "make_fire":
      return fromWorld(makeFire(w, a), "make_fire", "make_fire");
    case "tend_fire":
      return fromWorld(tendFire(w, a), "tend_fire", "warm_by_fire");
    case "boil_water":
      return fromWorld(boilWater(w, a), "boil_water", "action_succeeded");
    case "cook":
      return fromWorld(cook(w, a, action.item), "cook", "action_succeeded");
    case "wear":
      return fromWorld(wear(w, a, action.item, action.remove ?? false), "wear", "action_succeeded");
    case "use_item":
      return fromWorld(useItem(w, a, action.item, action.target), "use_item", "action_succeeded");
    case "repair_shelter":
      return fromWorld(repairShelter(w, a), "repair_shelter", "action_succeeded");
    case "craft":
      return fromWorld(craft(w, a, action.target), "craft", "action_succeeded");
    case "repair":
      return fromWorld(repair(w, a, action.item), "repair", "action_succeeded");
    case "build":
      return fromWorld(build(w, a, action.target), "build", "action_succeeded");
    case "plant":
      return fromWorld(plant(w, a, action.item), "plant", "action_succeeded");
    case "tend_plot":
      return fromWorld(tendPlot(w, a, action.target ?? ""), "tend_plot", "action_succeeded");
    case "treat_wound": {
      const untreated = m.body.wounds.some((x) => !x.treated);
      return {
        r: null,
        body: { type: "treat_wound", woundId: action.wound_id, quality: 0.8, minutes: 10 },
        text: untreated ? "You clean and bind the wound." : "You find no wound that needs it.",
        minutes: 10,
        ok: untreated,
        facts: {},
        routine: untreated ? "action_succeeded" : "action_failed",
      };
    }
    default:
      return fail("You cannot do that.");
  }
}

const targetOf = (a: ActionT): string => {
  const x = a as Record<string, unknown>;
  const t = x["station"] ?? x["target"] ?? x["item"] ?? x["source"] ?? "";
  return `${a.type}:${String(t).toLowerCase()}`;
};

/** Runs one Resident action to completion. Time advances by the action's duration (a macro-action). */
export async function executeAction(
  m: MindState,
  action: ActionT,
  tools: Tools,
  allow: Allow,
): Promise<{ mind: MindState; out: ExecOutcome }> {
  const t0 = m.world.t;
  const key = targetOf(action);
  const actor: Actor = {
    pos: { x: m.pos.x, z: m.pos.z },
    inventory: m.inventory,
    skills: m.skills,
  };
  const onMenu = allow.menu.has(action.type);
  let p: Plan = onMenu ? plan(m, actor, action) : fail("You cannot do that right now.");
  let tool: ExecOutcome["tool"] = null;
  let lastResult: string | null = null;

  // tools (stubs in wave 1): the result is untrusted text for the NEXT prompt
  if (onMenu && (action.type === "web_search" || action.type === "read_page")) {
    const permitted = action.type === "web_search" ? allow.search : allow.fetch;
    const input = action.type === "web_search" ? action.query : action.url;
    if (!permitted) p = fail("The terminal does not respond.", 2);
    else {
      const outcome = await (action.type === "web_search"
        ? tools.webSearch(input)
        : tools.readPage(input, action.type === "read_page" ? action.from : undefined));
      tool = { name: action.type, input, outcome };
      lastResult = outcome.text;
      p = {
        ...p,
        ok: outcome.ok,
        text: outcome.ok ? "You read what the terminal shows." : "The terminal gives no answer.",
        routine: outcome.ok ? "action_succeeded" : "action_failed",
      };
    }
  }

  // a hunt that missed still changed the world (the animal was disturbed) and moved the Resident
  const hunted = !!p.r && typeof p.r.facts["hunted"] === "string";
  const w0 = p.r && (p.r.ok || hunted) ? p.r.world : m.world;
  const walk = p.r?.walk;
  const a1 = p.r?.actor ?? actor;
  const env = bodyEnvironmentFromWorld(environmentAt(w0, a1.pos));
  // hunt facts (wound_type/location/severity) become a Wound through the body's own path
  const huntWound = p.r ? woundFromFacts(p.r.facts) : null;
  const hw = huntWound ? applyWound(m.body, huntWound) : null;
  const res = performAction(hw ? hw.body : m.body, p.body, env, a1.skills);
  if (hw) {
    res.events.unshift(...hw.events);
    res.wake.push(...hw.wake);
  }
  const world = advance(w0, Math.max(res.state.t, w0.t));
  let body = res.state;
  const inv = advanceInventory(a1.inventory, world, w0.t, world.t);
  if (body.alive && body.t < world.t) {
    const pad = advanceBody(
      body,
      bodyEnvironmentFromWorld(environmentAt(world, a1.pos)),
      { asleep: false, effort: 1 },
      world.t - body.t,
    );
    body = pad.state;
    res.events.push(...pad.events);
    res.wake.push(...pad.wake);
  }
  const minutes = world.t - t0;

  let heading = m.pos.heading;
  if (walk && walk.points.length >= 2) {
    const q = walk.points[walk.points.length - 1]!;
    const prev = walk.points[walk.points.length - 2]!;
    if (Math.hypot(q.x - prev.x, q.z - prev.z) > 1e-6)
      heading = Math.atan2(q.x - prev.x, q.z - prev.z);
  }
  let mind: MindState = {
    ...m,
    world,
    body,
    inventory: inv,
    skills: res.skills,
    pos: { x: a1.pos.x, z: a1.pos.z, heading },
    last_result: lastResult,
    actionFireStart: w0.fires.some((fire) => fire.fuel > 0)
      ? { t: w0.t, fires: w0.fires }
      : undefined,
  };
  mind = { ...mind, station: nearStation(mind, mind.pos) };
  // wounds from the hunt itself are logged like any other injury
  if (hw && huntWound)
    mind = {
      ...mind,
      animal_events: [
        ...(mind.animal_events ?? []),
        { t: t0, wound_id: hw.id, type: huntWound.type, location: huntWound.location, text: "" },
      ],
    };
  // animals over the time this action took (decision 66); their sentences join the result text
  // the position at each moment: along the walk, then where the action ended (not only the end point)
  const posAt = walk
    ? (t: number) => (walk.minutes > 0 ? positionAlong(walk, Math.max(0, t - t0)) : a1.pos)
    : undefined;
  const hz = animalStep(mind, w0, t0, world.t, p.body.type === "sleep", false, posAt);
  mind = hz.mind;
  res.events.push(...hz.events);
  res.wake.push(...hz.wake);
  if (action.type === "move_to" && p.ok) mind = { ...mind, station: action.station };

  // body sensations of reflexes/sudden events, in body language only
  const reflexLines = renderReflexEvents(res.events, mind.organism.temperament, world.t);
  const woke = p.body.type === "sleep" && res.interrupted && wakeReason(body) !== null;
  let text = p.text;
  if (hz.texts.length) text += ` ${hz.texts.join(" ")}`;
  if (p.body.type === "sleep") text += woke ? " You wake before you meant to." : " You wake.";
  if (reflexLines.length) text += ` ${reflexLines.join(" ")}`;
  if (!body.alive) text += " Everything goes dark.";

  const sickened = res.outcome["sickened"] !== undefined;
  const hurt = res.events.some((e) => e.kind === "injury");
  const routine: RoutineEvent = sickened ? "sickened" : hurt ? "minor_injury" : p.routine;

  const lookPlain = action.type === "look_at" ? perceive(m.world, m.pos).text : "";
  const meaningful =
    (tool !== null && tool.outcome.ok) ||
    (action.type === "look_at" && p.ok && p.text !== lookPlain);

  const viewer: ViewerEvent[] = [];
  const span = (kind: string, data: Record<string, unknown>, a = t0, b = world.t) =>
    viewer.push({ kind, t_start: isoAt(m, a), t_end: isoAt(m, Math.max(a, b)), data });
  span("thought", { text: action.thought }, t0, t0 + 0.5);
  const workStart = Math.min(world.t, t0 + (walk?.minutes ?? 0));
  if (walk && walk.points.length >= 2)
    span(
      "walk",
      { waypoints: walk.points.map((q) => ({ x: q.x, z: q.z })), speed: walk.speed },
      t0,
      workStart,
    );
  if (
    action.type === "write_journal" ||
    action.type === "write_note" ||
    action.type === "draw_map" ||
    action.type === "write_unsent"
  )
    span("anim", { name: "write", station: "journal_table" });
  if (tool) span("anim", { name: "read" });
  if (p.restPlacement && p.body.type === "rest") span("anim", { name: "rest", ...p.restPlacement });
  if (p.restPlacement && p.body.type === "sleep") {
    span("sleep_start", p.restPlacement);
    span("sleep_end", {}, world.t, world.t);
  }
  if (p.body.type === "handle_fire" || (action.type === "make_fire" && p.facts.burn_risk))
    span("anim", { name: action.type }, workStart);
  viewer.push(...changedFires(m, w0), ...fireAdvanceEvents(m, w0, world.t));
  if (p.ok && (action.type === "eat" || action.type === "drink"))
    span(
      "consume",
      {
        item: String(p.facts.item ?? p.facts.source ?? action.type),
        kind: action.type,
      },
      workStart,
    );
  if (p.ok && p.facts.gathered !== undefined && Number(p.facts.gathered) > 0)
    span(
      "gather",
      {
        target: String(p.facts.kind ?? "plants"),
        gained: [{ item: String(p.facts.item), qty: Number(p.facts.gathered) }],
        ...(p.facts.kind !== undefined ? { node_kind: String(p.facts.kind) } : {}),
      },
      workStart,
    );
  if (!body.alive) span("death", { cause: body.cause_of_death ?? "unknown" }, world.t, world.t);

  return {
    mind,
    out: {
      ok: p.ok,
      text,
      minutes,
      facts: p.facts,
      reflex: res.events,
      wake: res.wake,
      interrupted: res.interrupted,
      tool,
      routine,
      meaningful,
      stimulus: tool ? tool.outcome.text.slice(0, 4000) : p.text,
      viewer,
      died: !body.alive,
      key,
    },
  };
}
