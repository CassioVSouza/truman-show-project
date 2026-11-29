export const PACKAGE = "world";
export * from "./types";
export {
  WORLD_CONFIG,
  NODE_DEFS,
  ITEM_DEFS,
  STARTER_KIT,
  STARTER_WOODPILE_LOGS,
  TARGET_WORDS,
} from "./config";
export type { WorldConfig, NodeDef, ItemDef } from "./config";
export { EXPANSION, RECIPES, CANOPY_KINDS } from "./expansion";
export type { Recipe, PlaceDef } from "./expansion";
export { BUILDING, SEED_ITEMS, GARDEN_WORDS } from "./building";
export type { StructureDef, CropDef } from "./building";
export {
  decayStructures,
  growPlots,
  structureShelter,
  structuresOf,
  plotsOf,
  plotStage,
} from "./buildingState";
export {
  build,
  plant,
  tendPlot,
  harvestPlot,
  repairStructure,
  matchStructure,
} from "./buildingActions";
export { generateExtras, placesOf, placeAt, extraNodesOf, migrateWorld } from "./extras";
export type { Extras } from "./extras";
export {
  ANIMALS,
  SPECIES_IDS,
  animalsNear,
  animalHazard,
  matchSpecies,
  speciesDef,
  pruneFauna,
  faunaOf,
} from "./animals";
export type { Sighting, AnimalHazard } from "./animals";
export type { SpeciesDef } from "./animalDefs";
export { hunt } from "./animalActions";
export { hash32, rand01, rngFrom, strHash } from "./rng";
export {
  abundanceRamp,
  ambientTempOutside,
  clockMinute,
  dayIndex,
  daylightAt,
  minuteOfDay,
  seasonAt,
  timeOfDay,
  weatherAt,
  yearDays,
} from "./climate";
export type { Weather, Clock } from "./climate";
export { generateMap, dist, insideCabin, nearestOnSegment } from "./map";
export type { WorldMap } from "./map";
export {
  planWalk,
  walkTimeline,
  positionAlong,
  walkableTrailSegments,
  recoverWalkPosition,
} from "./path";
export type { WalkPlan } from "./path";
export {
  advanceInventory,
  describeInventory,
  describeStack,
  findItem,
  foodEffects,
  invAdd,
  invCount,
  invRemove,
  itemDef,
  starterInventory,
  wornInsulation,
  wearTool,
} from "./items";
export type { FoodEffects } from "./items";
export { fireState } from "./fire";
export {
  createWorld,
  advance,
  environmentAt,
  shelterAt,
  mapOf,
  walkMapOf,
  fireTimeline,
} from "./world";
export { perceive, lookAt, occupancyGrid, bearingDeg, visibleRange } from "./perception";
export type { Perception } from "./perception";
export {
  moveTo,
  gather,
  chop,
  fish,
  drink,
  fillJar,
  useItem,
  eat,
  makeFire,
  tendFire,
  boilWater,
  cook,
  wear,
  repairShelter,
  craft,
  repair,
  matchRecipe,
  restSpot,
  restHeading,
} from "./actions";
export type { Actor, ActionResult, Facts } from "./actions";
