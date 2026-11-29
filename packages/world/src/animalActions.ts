// Slice C action: try to take an animal (reached through `gather` when the target names one).
// Free-text targets, generic sentences, nothing listed to the Resident. Dangerous animals are not
// forbidden: trying is allowed and the animal may turn on the one trying (a wound in `facts.wound`,
// applied by the body engine through its existing injury mechanics).
import { fail, sk, wearOut, type ActionResult, type Actor } from "./actions";
import { animalsNear, faunaOf, matchSpecies, speciesDef } from "./animals";
import { WORLD_CONFIG, type WorldConfig } from "./config";
import { describeStack, invAdd, invCount } from "./items";
import { dist } from "./map";
import { planWalkNear } from "./path";
import { rngFrom, strHash } from "./rng";
import type { WorldState } from "./types";
import { walkMapOf } from "./world";

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/** Returns undefined when the target does not name an animal (the caller carries on gathering). */
export function hunt(
  w: WorldState,
  a: Actor,
  target: string,
  minutes?: number,
  cfg: WorldConfig = WORLD_CONFIG,
): ActionResult | undefined {
  const sid = matchSpecies(target, cfg);
  if (!sid) return undefined;
  const def = speciesDef(sid);
  if (!def) return undefined;
  const near = animalsNear(w, a.pos, cfg.animals.searchRadius, w.t, cfg, [sid]).sort(
    (p, q) => dist(p, a.pos) - dist(q, a.pos),
  );
  const prey = near[0];
  if (!prey) return fail(w, a, "You look about but see nothing like that close by.", 3);
  if (!def.take) {
    return fail(w, a, "It is too quick and too small to take; it is gone before you are near.", 3);
  }
  const map = walkMapOf(w, cfg);
  const walk = planWalkNear(map, a.pos, prey, cfg.reach, cfg, 0);
  if (!walk.reached) return fail(w, a, "You cannot find a clear way to reach it.");
  const here: Actor = { ...a, pos: walk.points[walk.points.length - 1]! };
  const rng = rngFrom(w.seed, w.t, strHash(prey.id), invCount(a.inventory, "raw_meat"));
  const tk = def.take;
  const toolStack = tk.tool
    ? a.inventory.find((i) => i.item === tk.tool!.item && i.qty > 0)
    : undefined;
  const toolF =
    tk.tool && toolStack ? 1 + (tk.tool.factor - 1) * clamp01(toolStack.condition ?? 1) : 1;
  const skill = sk(a, "hunting");
  const wanted = minutes ?? tk.stalkMinutes;
  const stalk = Math.max(
    cfg.resources.minGatherMinutes,
    Math.min(cfg.resources.maxGatherMinutes, Math.round(wanted)),
  );
  // longer patience improves the odds a little; the animal's block still ends on schedule
  const patience = 1 + 0.5 * clamp01((stalk - tk.stalkMinutes) / Math.max(1, tk.stalkMinutes));
  const chance = clamp01((tk.base + tk.skillGain * skill) * toolF * patience);
  const mins = walk.minutes + stalk;
  const at = { x: prey.x, z: prey.z };
  const record = (kill: boolean): WorldState => ({
    ...w,
    fauna: {
      taken: [
        ...faunaOf(w).taken,
        { id: prey.id, species: sid, ...at, at: w.t, until: prey.until, kill },
      ],
    },
  });

  let wound: { type: "bite"; location: string; severity: number } | undefined;
  let hurt = "";
  if (tk.fights && rng() < tk.fights.chance) {
    const f = tk.fights;
    const loc = f.locations[Math.floor(rng() * f.locations.length)] as string;
    wound = {
      type: "bite",
      location: loc,
      severity: Math.round((f.severity[0] + rng() * (f.severity[1] - f.severity[0])) * 100) / 100,
    };
    hurt = ` ${f.text}`;
  }
  const facts = {
    hunted: sid,
    ...(wound
      ? { wound_type: wound.type, wound_location: wound.location, wound_severity: wound.severity }
      : {}),
  };
  if (rng() >= chance) {
    return {
      ok: false,
      minutes: mins,
      text: `It bolts before you are close enough.${hurt}`,
      world: record(false),
      actor: here,
      facts: { ...facts, gathered: 0, skill: "hunting" },
      walk,
    };
  }
  let inv = a.inventory;
  for (const y of tk.yield) inv = invAdd(inv, y.item, y.qty);
  const text = `You take it. You come away with ${tk.yield.map((y) => describeStack(y)).join(" and ")}.${hurt}`;
  let r: ActionResult = {
    ok: true,
    minutes: mins,
    text,
    world: record(true),
    actor: { ...here, inventory: inv },
    facts: {
      ...facts,
      gathered: tk.yield.reduce((n, y) => n + y.qty, 0),
      item: tk.yield[0]!.item,
      work: "hunt",
      skill: "hunting",
    },
    walk,
  };
  if (tk.tool && toolStack) r = wearOut(r, tk.tool.item, cfg);
  return r;
}
