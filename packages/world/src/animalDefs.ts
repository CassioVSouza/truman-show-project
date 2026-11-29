// Animal tables (decisions 52, 53, 66; world slice C): rates and species only. No imports of runtime
// code, so config.ts can include it without import cycles. Logic lives in animals.ts.
import type { ItemDef } from "./config";
import type { PlaceType, Season, TimeOfDay } from "./types";

type PerSeason = Record<Season, number>;
const ps = (spring: number, summer: number, autumn: number, winter: number): PerSeason => ({
  spring,
  summer,
  autumn,
  winter,
});
type PerTod = Record<TimeOfDay, number>;
const pt = (dawn: number, day: number, dusk: number, night: number): PerTod => ({
  dawn,
  day,
  dusk,
  night,
});

export interface SpeciesDef {
  one: string; // "a hare"
  many: string; // "hares"
  /** Heard (not seen) within `hearRadius`; plain sentence. */
  sound?: string;
  hearRadius?: number;
  /** Chance a ground cell holds one in a given hour block, before the factors below. */
  density: number;
  season: PerSeason;
  tod: PerTod;
  /** Habitat: weight in open ground, per place type, and whether it needs the water's edge. */
  habitat: { open: number; places: Partial<Record<PlaceType, number>>; water?: boolean };
  /** Share of density kept with no tree cover at all (1 = indifferent to cover). */
  coverBase: number;
  /** A burning fire within this many metres keeps it away. */
  fireShy?: number;
  /** Words the Resident may use for it (free text, lowercase). */
  words: string[];
  /** Taking it. Absent: nothing to take. */
  take?: {
    yield: { item: string; qty: number }[];
    base: number; // chance at no skill, no tool
    skillGain: number; // added at skill 100
    tool?: { item: string; factor: number };
    stalkMinutes: number;
    /** It turns on the one trying: chance, and the wound it may leave. */
    fights?: { chance: number; severity: [number, number]; locations: string[]; text: string };
  };
  /** Harm to someone who stays within reach of it (see `animalHazard`). */
  hazard?: {
    radius: number;
    perHour: number; // chance per hour when present and nothing protects
    fireFactor: number; // multiplier with a burning fire close by
    shelterFactor: number; // chance reduced by (quality * this)
    asleepFactor: number; // multiplier while asleep
    severity: [number, number];
    locations: string[];
    text: string;
  };
}

const LIMBS = ["left arm", "right arm", "left leg", "right leg", "shoulder"];

const SPECIES: Record<string, SpeciesDef> = {
  hare: {
    one: "a hare",
    many: "hares",
    density: 0.07,
    season: ps(1.2, 1.2, 1, 0.5),
    tod: pt(1.4, 0.4, 1.4, 0.3),
    habitat: { open: 0.6, places: { meadow: 1.8, birch_grove: 1.2, marsh: 0.5, hill: 0.5 } },
    coverBase: 0.4,
    words: ["hare", "hares", "rabbit", "rabbits"],
    take: {
      yield: [{ item: "raw_meat", qty: 2 }],
      base: 0.06,
      skillGain: 0.4,
      tool: { item: "knife", factor: 1.3 },
      stalkMinutes: 12,
    },
  },
  grouse: {
    one: "a plump brown bird",
    many: "plump brown birds",
    sound: "Something rustles and clucks low in the undergrowth.",
    hearRadius: 25,
    density: 0.05,
    season: ps(1, 0.9, 1.2, 0.5),
    tod: pt(1.3, 0.9, 1.2, 0.05),
    habitat: { open: 0.8, places: { birch_grove: 1.6, meadow: 1.0, marsh: 0.4 } },
    coverBase: 0.3,
    words: ["bird", "birds", "grouse", "partridge", "fowl"],
    take: {
      yield: [{ item: "raw_meat", qty: 1 }],
      base: 0.05,
      skillGain: 0.4,
      tool: { item: "knife", factor: 1.2 },
      stalkMinutes: 14,
    },
  },
  songbird: {
    one: "a small bird in the branches",
    many: "small birds in the branches",
    sound: "Small birds call from the trees.",
    hearRadius: 40,
    density: 0.2,
    season: ps(1.5, 1.2, 0.6, 0.1),
    tod: pt(1.5, 1, 0.8, 0),
    habitat: { open: 0.7, places: { birch_grove: 1.6, meadow: 0.6 } },
    coverBase: 0.15,
    words: ["songbird", "songbirds", "sparrow", "finch"],
  },
  crow: {
    one: "a black crow",
    many: "black crows",
    sound: "A crow calls, hoarse and far off.",
    hearRadius: 60,
    density: 0.06,
    season: ps(1, 1, 1.2, 1.4),
    tod: pt(1, 1, 0.8, 0.05),
    habitat: { open: 1, places: { hill: 1.5, meadow: 1.2, stone_ring: 1.5 } },
    coverBase: 0.7,
    words: ["crow", "crows", "raven"],
  },
  duck: {
    one: "a duck on the water",
    many: "ducks on the water",
    sound: "Wings beat and splash somewhere along the water.",
    hearRadius: 45,
    density: 0.16,
    season: ps(1.3, 0.8, 1.4, 0.15),
    tod: pt(1.3, 1, 1.3, 0.2),
    habitat: { open: 0, places: { pond: 2, marsh: 1.5 }, water: true },
    coverBase: 0.8,
    words: ["duck", "ducks", "waterfowl"],
    take: {
      yield: [{ item: "raw_meat", qty: 2 }],
      base: 0.03,
      skillGain: 0.35,
      tool: { item: "knife", factor: 1.2 },
      stalkMinutes: 16,
    },
  },
  frog: {
    one: "a small green frog",
    many: "small green frogs",
    sound: "Frogs croak in the wet ground nearby.",
    hearRadius: 30,
    density: 0.18,
    season: ps(1.4, 1.2, 0.5, 0),
    tod: pt(0.8, 0.5, 1.3, 1.5),
    habitat: { open: 0, places: { pond: 2, marsh: 2 }, water: true },
    coverBase: 0.7,
    words: ["frog", "frogs", "toad"],
    take: {
      yield: [{ item: "raw_meat", qty: 1 }],
      base: 0.25,
      skillGain: 0.4,
      stalkMinutes: 6,
    },
  },
  wolf: {
    one: "a large grey wolf",
    many: "large grey wolves",
    sound: "A long howl rises from somewhere in the trees.",
    hearRadius: 140,
    density: 0.012,
    season: ps(0.2, 0.1, 0.6, 2),
    tod: pt(1.2, 0.2, 1.5, 1.8),
    habitat: { open: 1, places: { meadow: 0.5, hill: 1.2 } },
    coverBase: 0.35,
    fireShy: 14,
    words: ["wolf", "wolves"],
    take: {
      yield: [
        { item: "raw_meat", qty: 4 },
        { item: "wolf_pelt", qty: 1 },
      ],
      base: 0.01,
      skillGain: 0.12,
      tool: { item: "knife", factor: 1.5 },
      stalkMinutes: 10,
      fights: {
        chance: 0.85,
        severity: [0.35, 0.8],
        locations: LIMBS,
        text: "It turns on you and its teeth close on you before you break free.",
      },
    },
    hazard: {
      radius: 25,
      perHour: 0.18,
      fireFactor: 0.05,
      shelterFactor: 0.7,
      asleepFactor: 1.4,
      severity: [0.3, 0.75],
      locations: LIMBS,
      text: "Something heavy hits you from the side and teeth close on you before it lets go and is gone.",
    },
  },
};

export const ANIMALS = {
  cell: 12, // m, ground cell edge
  blockMinutes: 60, // an animal stays put for one block, then the ground is redrawn
  searchRadius: 30, // m, how far the Resident looks for something to take
  coverRadius: 9, // m, trees counted as cover
  coverFull: 4, // trees within the radius for full cover
  waterEdge: 4, // m, "at the water's edge"
  edgeMargin: 3, // keep animals this far inside the finite edge
  pressure: 0.6, // density multiplier per recent kill of the species nearby
  pressureRadius: 45,
  pressureHours: 72,
  maxHeardLines: 2,
  hearRange: 140, // m, largest hearing radius of any species
  densityCeiling: 3, // largest product of the per-place, per-season, per-time weights (cheap reject)
  species: SPECIES,
};


/** Items the animal layer adds (merged into ITEM_DEFS by config.ts). */
export const FAUNA_ITEM_DEFS: Record<string, ItemDef> = {
  raw_meat: {
    noun: "piece of raw meat",
    plural: "pieces of raw meat",
    kind: "food",
    words: ["raw meat", "meat", "flesh"],
    satiety: 26,
    reserve: 10,
    toxicity: 0.3,
    spoilPerHour: 0.04,
    nutrient: "protein",
    cooksTo: "cooked_meat",
  },
  cooked_meat: {
    noun: "piece of cooked meat",
    plural: "pieces of cooked meat",
    kind: "food",
    words: ["cooked meat", "roast meat", "meat"],
    satiety: 38,
    reserve: 16,
    toxicity: 0.03,
    spoilPerHour: 0.02,
    nutrient: "protein",
  },
  wolf_pelt: {
    noun: "grey pelt",
    plural: "grey pelts",
    kind: "material",
    words: ["pelt", "hide", "fur", "skin"],
  },
};
