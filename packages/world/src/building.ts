// Building and gardening (decisions 52, 53, 60; world slice B). Content is rates and objects only:
// structures are things that stand and wear, plots are things that grow. No recipes are listed to the
// Resident, no goals, no events. Tune numbers here; the logic lives in `buildingActions.ts`.
import type { Season } from "./types";

type PerSeason = Record<Season, number>;
const ps = (spring: number, summer: number, autumn: number, winter: number): PerSeason => ({
  spring,
  summer,
  autumn,
  winter,
});

export interface StructureDef {
  noun: string;
  words: string[]; // how the Resident may name it (free text, lowercase)
  needs: { item: string; qty: number }[]; // consumed
  tools?: string[]; // carried, not consumed (they wear)
  minutes: number; // at neutral skill
  /** Shelter given to anyone within `radius` m while standing (scaled by integrity). */
  shelter?: { radius: number; quality: number };
  decayPerHour: number; // integrity lost per hour in calm dry weather
  /** Mending: material used, and integrity regained at neutral skill. */
  repair: { item: string; qty: number; gain: number };
  look: { sound: string; worn: string; ruin: string; many: string };
  made: string; // sentence after a successful build
}

export interface CropDef {
  words: string[]; // names for the planted thing and its plot
  growthPerHour: number; // fraction of full growth per hour at best conditions
  seasonGrowth: PerSeason;
  rainBoost: number; // extra growth fraction at full precipitation
  frostLoss: PerSeason; // health lost per hour by season
  yield: number; // units at full health on harvest
  perennial: boolean; // keeps growing after harvest
  regrowTo: number; // growth after a harvest, when perennial
  look: { young: string; growing: string; ripe: string; withered: string; many: string };
}

export const BUILDING = {
  spacing: 2.2, // between structures
  plotSpacing: 0.9, // between plots
  clearNode: 1.4, // from any resource node
  clearWater: 1.2, // extra margin from river, pool, spring, ponds
  clearStation: 1.5, // from stations (bed, hearth, door ...)
  edgeMargin: 4,
  build: { effort: 2.0, skillMinutes: 0.5 },
  repair: { minutes: 14, effort: 1.4, baseSkill: 0.7, skillGain: 0.6, needsBelow: 0.92 },
  decay: { wind: 1, precip: 1.5 }, // multiplier per unit of wind and precipitation
  structures: {
    lean_to: {
      noun: "lean-to",
      words: ["lean-to", "lean to", "leanto", "shelter", "hut", "lodge", "bivouac", "cover"],
      needs: [
        { item: "firewood", qty: 6 },
        { item: "cordage", qty: 2 },
        { item: "bark", qty: 4 },
      ],
      tools: ["knife"],
      minutes: 120,
      shelter: { radius: 2.2, quality: 0.5 },
      decayPerHour: 0.0012,
      repair: { item: "bark", qty: 2, gain: 0.35 },
      look: {
        sound: "a low lean-to of branches and bark",
        worn: "a sagging lean-to with gaps in its bark roof",
        ruin: "a collapsed heap of branches and bark",
        many: "lean-tos",
      },
      made: "You raise a low lean-to of branches and bark.",
    },
    windbreak: {
      noun: "windbreak",
      words: ["windbreak", "wind break", "screen", "wall", "barrier", "fence"],
      needs: [
        { item: "firewood", qty: 4 },
        { item: "reeds", qty: 6 },
      ],
      minutes: 60,
      shelter: { radius: 1.8, quality: 0.22 },
      decayPerHour: 0.0018,
      repair: { item: "reeds", qty: 3, gain: 0.4 },
      look: {
        sound: "a screen of stakes woven with reeds",
        worn: "a leaning screen of stakes and thin reeds",
        ruin: "a fallen row of stakes and reeds",
        many: "reed screens",
      },
      made: "You set stakes in the ground and weave reeds between them.",
    },
    cairn: {
      noun: "cairn",
      words: [
        "cairn",
        "marker",
        "mark",
        "pile of stones",
        "stone pile",
        "monument",
        "stack of stones",
      ],
      needs: [{ item: "stone", qty: 5 }],
      minutes: 30,
      decayPerHour: 0.0003,
      repair: { item: "stone", qty: 2, gain: 0.5 },
      look: {
        sound: "a neat stacked pile of stones",
        worn: "a lopsided pile of stones",
        ruin: "a scatter of toppled stones",
        many: "stacked piles of stones",
      },
      made: "You stack the stones into a pile that stands on its own.",
    },
  } as Record<string, StructureDef>,
  garden: {
    plantMinutes: 10,
    tendMinutes: 15,
    harvestMinutes: 12,
    effort: 1.2,
    skill: "gardening",
    skillPlant: 0.5, // fraction of extra speed at full skill
    careGain: 0.55, // care added by one tending
    skillCare: 0.3, // how much skill scales it (0 = not at all)
    tendedAbove: 0.9, // already looked after at or above this care
    careDecayPerHour: 0.01,
    rainCare: 0.03, // care added per hour by full rain
    careFloor: 0.35, // growth factor at zero care
    neglectBelow: 0.1, // care under this adds neglectLoss
    neglectLoss: 0.002,
    heal: 0.002, // health regained per hour when well kept and unharmed
    healAbove: 0.6,
    yieldSkill: 0.4, // extra yield fraction at full skill
  },
  crops: {
    roots: {
      words: ["root", "roots", "tuber", "tubers"],
      growthPerHour: 0.004,
      seasonGrowth: ps(1, 1.1, 0.5, 0),
      rainBoost: 0.3,
      frostLoss: ps(0, 0, 0.0005, 0.003),
      yield: 4,
      perennial: false,
      regrowTo: 0,
      look: {
        young: "a small patch of turned earth with tiny green shoots",
        growing: "a patch of leafy green tops in turned earth",
        ripe: "a patch of full, heavy leaves over fat roots",
        withered: "a patch of shrivelled brown stalks",
        many: "patches of turned earth",
      },
    },
    herbs: {
      words: ["herb", "herbs", "leaf", "leaves"],
      growthPerHour: 0.01,
      seasonGrowth: ps(1, 1, 0.6, 0),
      rainBoost: 0.2,
      frostLoss: ps(0, 0, 0.001, 0.002),
      yield: 3,
      perennial: true,
      regrowTo: 0.5,
      look: {
        young: "a small tuft of new green sprigs",
        growing: "a bushy tuft of green herbs",
        ripe: "a thick, fragrant tuft of herbs",
        withered: "a bare, brown tuft of dead stems",
        many: "tufts of herbs",
      },
    },
    nuts: {
      words: ["nut", "nuts", "hazelnut", "hazelnuts"],
      growthPerHour: 0.0012,
      seasonGrowth: ps(1, 1, 0.8, 0.1),
      rainBoost: 0.2,
      frostLoss: ps(0, 0, 0, 0.0003),
      yield: 7,
      perennial: true,
      regrowTo: 0.15,
      look: {
        young: "a thin shoot stuck in the ground",
        growing: "a young sapling, thin and leafy",
        ripe: "a young hazel hung with nuts",
        withered: "a bare, dead stick",
        many: "young saplings",
      },
    },
    berries: {
      words: ["berry", "berries"],
      growthPerHour: 0.003,
      seasonGrowth: ps(1, 1.2, 0.6, 0),
      rainBoost: 0.3,
      frostLoss: ps(0, 0, 0.0004, 0.0015),
      yield: 5,
      perennial: true,
      regrowTo: 0.4,
      look: {
        young: "a few new canes pushing from the ground",
        growing: "a low, leafy berry bush",
        ripe: "a low bush heavy with berries",
        withered: "a tangle of dry, brittle canes",
        many: "low bushes",
      },
    },
  } as Record<string, CropDef>,
};

export type BuildingConfig = typeof BUILDING;

/** Which carried item plants which crop (item id -> crop id). */
export const SEED_ITEMS: Record<string, string> = {
  roots: "roots",
  herbs: "herbs",
  nuts: "nuts",
  berries: "berries",
};

/** Words that make a gather target mean the garden rather than wild nodes. */
export const GARDEN_WORDS: string[] = [
  "garden",
  "plot",
  "crop",
  "crops",
  "harvest",
  "what i planted",
  "what i sowed",
  "planted",
  "sown",
];
