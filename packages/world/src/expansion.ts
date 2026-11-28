// Expansion layer 1 tables (decision 53): places, new gatherable nodes, items and recipes.
// Content is world rates and objects only. No story, no goals, no hints. Tune numbers here.
import type { ItemDef, NodeDef } from "./config";
import type { NodeKind, PlaceType, Season } from "./types";

type PerSeason = Record<Season, number>;
const ps = (spring: number, summer: number, autumn: number, winter: number): PerSeason => ({
  spring,
  summer,
  autumn,
  winter,
});
const NODE = (
  d: Partial<NodeDef> & Pick<NodeDef, "item" | "cap" | "yieldPerMin" | "skill">,
): NodeDef => ({
  lookalikeChance: 0,
  regrow: 0,
  seasonCap: ps(1, 1, 1, 1),
  seasonRegrow: ps(1, 1, 1, 1),
  rainRegrow: 0.2,
  ...d,
});

export const EXT_NODE_DEFS: Record<
  | "birch_tree"
  | "pine_tree"
  | "fibre_plant"
  | "hazel_thicket"
  | "wild_hive"
  | "nest_site"
  | "bone_scatter",
  NodeDef
> = {
  birch_tree: NODE({
    item: "bark",
    cap: 8,
    regrow: 0.004,
    yieldPerMin: 0.3,
    skill: "foraging",
    toolUse: { item: "knife", factor: 1, required: true },
  }),
  pine_tree: NODE({
    item: "resin",
    cap: 5,
    regrow: 0.003,
    seasonCap: ps(1, 1, 0.8, 0.5),
    yieldPerMin: 0.1,
    skill: "foraging",
  }),
  fibre_plant: NODE({
    item: "fibre",
    cap: 14,
    regrow: 0.04,
    seasonCap: ps(0.6, 1, 0.9, 0.2),
    seasonRegrow: ps(1, 1.1, 0.6, 0.1),
    yieldPerMin: 0.5,
    skill: "foraging",
    toolUse: { item: "knife", factor: 1.3 },
  }),
  hazel_thicket: NODE({
    item: "nuts",
    cap: 12,
    regrow: 0.02,
    seasonCap: ps(0, 0.3, 1, 0.2),
    seasonRegrow: ps(0, 0.4, 1.2, 0.1),
    yieldPerMin: 0.35,
    skill: "foraging",
  }),
  wild_hive: NODE({
    item: "honey",
    cap: 4,
    regrow: 0.006,
    seasonCap: ps(0.6, 1, 0.8, 0),
    seasonRegrow: ps(1, 1.2, 0.6, 0),
    yieldPerMin: 0.08,
    skill: "foraging",
  }),
  nest_site: NODE({
    item: "eggs",
    cap: 5,
    regrow: 0.03,
    seasonCap: ps(1, 0.6, 0.1, 0),
    seasonRegrow: ps(1.4, 0.8, 0, 0),
    yieldPerMin: 0.3,
    skill: "foraging",
  }),
  bone_scatter: NODE({
    item: "bones",
    cap: 5,
    regrow: 0.002,
    yieldPerMin: 0.2,
    skill: "foraging",
  }),
};

/** Tool boosts on pre-existing nodes (merged into NODE_DEFS by config.ts). Nobody carries these at the start. */
export const EXT_NODE_TOOL_USE: Partial<Record<NodeKind, NonNullable<NodeDef["toolUse"]>>> = {
  tree: { item: "stone_axe", factor: 2.5 },
  root_patch: { item: "digging_stick", factor: 1.6 },
};

const MAT = (noun: string, plural: string, words: string[]): ItemDef => ({
  noun,
  plural,
  kind: "material",
  words,
});
const FOOD = (
  noun: string,
  plural: string,
  words: string[],
  satiety: number,
  reserve: number,
  extra: Partial<ItemDef> = {},
): ItemDef => ({
  noun,
  plural,
  kind: "food",
  words,
  satiety,
  reserve,
  toxicity: 0,
  spoilPerHour: 0,
  ...extra,
});

export const EXT_ITEM_DEFS: Record<string, ItemDef> = {
  fibre: MAT("bundle of plant fibre", "bundles of plant fibre", [
    "fibre",
    "fiber",
    "stalk",
    "stalks",
  ]),
  bark: MAT("strip of birch bark", "strips of birch bark", ["bark", "birch bark"]),
  resin: MAT("lump of sticky resin", "lumps of sticky resin", ["resin", "sap", "pitch"]),
  bones: MAT("old bone", "old bones", ["bone", "bones"]),
  cordage: MAT("length of cord", "lengths of cord", ["cord", "cordage", "rope", "twine", "string"]),
  nuts: FOOD("handful of nuts", "handfuls of nuts", ["nut", "nuts", "hazelnut"], 16, 9, {
    spoilPerHour: 0.0008,
    nutrient: "fat",
  }),
  honey: FOOD("piece of honeycomb", "pieces of honeycomb", ["honey", "honeycomb", "comb"], 14, 10, {
    nutrient: "sugar",
  }),
  eggs: FOOD("egg", "eggs", ["egg", "eggs"], 12, 5, {
    toxicity: 0.08,
    spoilPerHour: 0.012,
    nutrient: "protein",
    cooksTo: "cooked_eggs",
  }),
  cooked_eggs: FOOD("cooked egg", "cooked eggs", ["cooked egg", "egg", "eggs"], 18, 8, {
    toxicity: 0.01,
    spoilPerHour: 0.01,
    nutrient: "protein",
  }),
  nut_cake: FOOD(
    "nut and honey cake",
    "nut and honey cakes",
    ["cake", "nut cake", "honey cake"],
    30,
    16,
    { spoilPerHour: 0.0015, nutrient: "fat" },
  ),
  dried_fish: FOOD(
    "strip of dried fish",
    "strips of dried fish",
    ["dried fish", "smoked fish", "fish"],
    28,
    12,
    { toxicity: 0.05, spoilPerHour: 0.002, nutrient: "protein" },
  ),
  stone_axe: {
    noun: "stone axe",
    plural: "stone axes",
    kind: "tool",
    words: ["axe", "hatchet", "stone axe"],
    wear: { perUse: 0.025, repair: { item: "resin", qty: 1, gain: 0.5 } },
  },
  digging_stick: {
    noun: "digging stick",
    plural: "digging sticks",
    kind: "tool",
    words: ["digging stick", "spade", "digger"],
    wear: { perUse: 0.03, repair: { item: "firewood", qty: 1, gain: 0.4 } },
  },
  reed_cloak: {
    noun: "reed cloak",
    plural: "reed cloaks",
    kind: "clothing",
    words: ["cloak", "reed cloak", "cape", "mantle"],
    insulation: 0.12,
  },
};

/** Wear for items that already exist in config.ts (merged in there). */
export const EXT_WEAR: Record<string, NonNullable<ItemDef["wear"]>> = {
  knife: { perUse: 0.015, repair: { item: "stone", qty: 1, gain: 0.5 } },
  flint_steel: { perUse: 0.01, repair: { item: "flint", qty: 1, gain: 0.4 } },
  cooking_pot: { perUse: 0.008, repair: { item: "clay", qty: 1, gain: 0.3 } },
  fishing_line: { perUse: 0.03, repair: { item: "cordage", qty: 1, gain: 0.6 } },
};

/** `boundary`: a word must start a word in the text ("nut" does not match "nutrition"). */
export const EXT_TARGET_WORDS: { kinds: NodeKind[]; words: string[]; boundary?: boolean }[] = [
  { kinds: ["birch_tree"], words: ["bark", "birch", "peel"], boundary: true },
  { kinds: ["pine_tree"], words: ["resin", "sap", "pine", "pitch"], boundary: true },
  {
    kinds: ["fibre_plant"],
    words: ["fibre", "fiber", "nettle", "flax", "stalk", "stalks"],
    boundary: true,
  },
  { kinds: ["hazel_thicket"], words: ["nut", "nuts", "hazel"], boundary: true },
  { kinds: ["wild_hive"], words: ["honey", "bees", "hive", "comb"], boundary: true },
  { kinds: ["nest_site"], words: ["egg", "eggs", "nest"], boundary: true },
  { kinds: ["bone_scatter"], words: ["bone", "bones"], boundary: true },
];

// ---------------- recipes ----------------
export interface Recipe {
  id: string;
  makes: { item: string; qty: number };
  needs: { item: string; qty: number }[]; // consumed
  tools?: string[]; // carried, not consumed (they wear)
  fire?: number; // needs a fire within reach; fuel minutes used
  minutes: number; // at neutral skill
  words: string[]; // how the Resident may name it (free text, lowercase)
}

export const RECIPES: Recipe[] = [
  {
    id: "cordage",
    makes: { item: "cordage", qty: 1 },
    needs: [{ item: "fibre", qty: 3 }],
    minutes: 12,
    words: ["cordage", "cord", "rope", "twine", "string"],
  },
  {
    id: "tinder",
    makes: { item: "tinder", qty: 3 },
    needs: [{ item: "bark", qty: 2 }],
    tools: ["knife"],
    minutes: 6,
    words: ["tinder", "kindling", "shred"],
  },
  {
    id: "digging_stick",
    makes: { item: "digging_stick", qty: 1 },
    needs: [{ item: "firewood", qty: 1 }],
    tools: ["knife"],
    minutes: 20,
    words: ["digging stick", "digging", "spade", "digger"],
  },
  {
    id: "stone_axe",
    makes: { item: "stone_axe", qty: 1 },
    needs: [
      { item: "stone", qty: 1 },
      { item: "firewood", qty: 1 },
      { item: "cordage", qty: 1 },
    ],
    minutes: 35,
    words: ["stone axe", "axe", "hatchet", "chopper"],
  },
  {
    id: "fishing_line",
    makes: { item: "fishing_line", qty: 1 },
    needs: [
      { item: "cordage", qty: 1 },
      { item: "bones", qty: 1 },
    ],
    minutes: 20,
    words: ["fishing line", "fishing", "hook"],
  },
  {
    id: "stone_knife",
    makes: { item: "knife", qty: 1 },
    needs: [
      { item: "flint", qty: 1 },
      { item: "firewood", qty: 1 },
      { item: "cordage", qty: 1 },
    ],
    minutes: 30,
    words: ["stone knife", "new knife", "knife", "blade"],
  },
  {
    id: "reed_cloak",
    makes: { item: "reed_cloak", qty: 1 },
    needs: [
      { item: "reeds", qty: 6 },
      { item: "cordage", qty: 1 },
    ],
    minutes: 40,
    words: ["reed cloak", "cloak", "cape", "mantle"],
  },
  {
    id: "cloth",
    makes: { item: "cloth", qty: 1 },
    needs: [{ item: "fibre", qty: 4 }],
    minutes: 25,
    words: ["cloth", "bandage", "rag", "weave"],
  },
  {
    id: "nut_cake",
    makes: { item: "nut_cake", qty: 2 },
    needs: [
      { item: "nuts", qty: 3 },
      { item: "honey", qty: 1 },
    ],
    minutes: 15,
    words: ["nut cake", "honey cake", "cake"],
  },
  {
    id: "dried_fish",
    makes: { item: "dried_fish", qty: 2 },
    needs: [{ item: "fish", qty: 2 }],
    fire: 15,
    minutes: 30,
    words: ["dried fish", "dry fish", "smoked fish", "smoke", "preserve"],
  },
  {
    id: "clay_pot",
    makes: { item: "cooking_pot", qty: 1 },
    needs: [{ item: "clay", qty: 5 }],
    fire: 40,
    minutes: 45,
    words: ["clay pot", "cooking pot", "pot"],
  },
];

// ---------------- places ----------------
export interface PlaceDef {
  type: PlaceType;
  radius: number;
  minDist: number; // from the cabin
  maxDist: number;
  counts: Partial<Record<NodeKind, number>>;
  ring?: { kind: NodeKind; count: number; radius: number }; // evenly spaced nodes on a circle
  nodeInner?: number; // nodes are scattered between these distances from the centre (default 0..radius)
  nodeOuter?: number;
}

export const EXPANSION = {
  /** Highest layer this build knows. migrateWorld brings saved worlds up to it. */
  layer: 1,
  edgeMargin: 10, // keep places this far inside the finite edge
  cabinClear: 20, // keep places this far from the cabin
  clearCore: 3, // no base-map node this close to a place centre
  gap: 4, // minimum empty ground between places and base features
  placeAttempts: 120,
  nodeAttempts: 40,
  caveQuality: 0.6, // shelter quality under the overhang
  pondIllness: 0.15,
  repair: { minutes: 12, effort: 0.8, baseSkill: 0.7, skillGain: 0.6, needsBelow: 0.98 },
  craft: { skillMinutes: 0.6, effort: 1.2 },
  wear: { wornBelow: 0.6, nearlyBelow: 0.25 },
  breakText: "gives way and comes apart for good",
  layers: {
    1: [
      {
        type: "meadow",
        radius: 9,
        minDist: 38,
        maxDist: 62,
        counts: { fibre_plant: 4, berry_bush: 2, root_patch: 2, herb_patch: 2, nest_site: 1 },
      },
      {
        type: "birch_grove",
        radius: 8,
        minDist: 45,
        maxDist: 75,
        counts: { birch_tree: 8, hazel_thicket: 3, mushroom_patch: 1, wild_hive: 1 },
      },
      {
        type: "marsh",
        radius: 9,
        minDist: 50,
        maxDist: 80,
        counts: { reed_bed: 3, fibre_plant: 3, nest_site: 2, clay_bank: 1, herb_patch: 1 },
      },
      {
        type: "cave",
        radius: 4,
        minDist: 60,
        maxDist: 90,
        counts: { bone_scatter: 2, stone_outcrop: 2, flint_nodule: 1 },
        nodeInner: 1.5, // keep the overhang itself clear
        nodeOuter: 5,
      },
      {
        type: "hill",
        radius: 10,
        minDist: 70,
        maxDist: 100,
        counts: { pine_tree: 5, stone_outcrop: 2 },
      },
      {
        type: "stone_ring",
        radius: 6,
        minDist: 40,
        maxDist: 70,
        counts: {},
        ring: { kind: "stone_outcrop", count: 6, radius: 4 },
      },
      {
        type: "pond",
        radius: 3.5,
        minDist: 35,
        maxDist: 65,
        counts: { reed_bed: 2, nest_site: 1 },
        nodeInner: 4.3, // on the bank, not in the water
        nodeOuter: 6,
      },
    ] as PlaceDef[],
  } as Record<number, PlaceDef[]>,
};

export type ExpansionConfig = typeof EXPANSION;

/** Kinds that give canopy cover (shelter) and block movement like trees. */
export const CANOPY_KINDS: readonly NodeKind[] = ["tree", "fruit_tree", "birch_tree", "pine_tree"];
