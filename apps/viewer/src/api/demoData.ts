import { generateExtras } from "@truman/world";
import {
  SCHEMA_VERSION,
  type ContextResponse,
  type Event,
  type LogEntry,
  type Snapshot,
} from "@truman/contracts";

// Offline/demo fallback dataset so the 3D cabin, Life menus,
// and Lab menus can be inspected locally with zero API keys or live backend.

const BASE_MS = Date.now() - 45_000;
const isoAt = (offsetSec: number): string => new Date(BASE_MS + offsetSec * 1000).toISOString();

export const DEMO_SNAPSHOT: Snapshot = {
  v: SCHEMA_VERSION,
  seq: 42,
  generated_at: isoAt(0),
  world: {
    seed: 104729,
    weather: "clear",
    places: generateExtras(104729, 1).places.map(({ id, type, x, z, radius }) => ({
      id,
      type,
      x,
      z,
      radius,
    })),
    entities: [
      { id: "hearth_fire", type: "fire", x: 2.0, z: 0.7, appearance: { state: "burning" } },
      { id: "woodpile_1", type: "woodpile", x: 2.0, z: 1.5, appearance: { amount: 14 } },
    ],
  },
  resident: {
    pose: { x: -1.7, z: -1.3, heading: 0.2 },
    station: "desk",
    body: {
      heart_rate: 72,
      heart_force: 0.42,
      breath_rate: 14,
      breath_depth: 0.55,
      muscle_tension: 0.26,
      hand_tremor: 0.05,
      skin_flush: 0.18,
      chest_warmth: 0.62,
      chest_pressure: 0.14,
      throat_tightness: 0.08,
      gut_knot: 0.1,
      gut_flutter: 0.24,
      pupil_light_sensitivity: 0.35,
      goosebumps: 0.06,
      tear_pressure: 0.04,
      face_tension: 0.16,
      heaviness: 0.22,
      head_pressure: 0.15,
      posture_openness: 0.68,
      pain_intensity: 0.03,
      urge_to_move: 0.38,
    },
    vitals: {
      health: 94,
      satiety: 76,
      energy_reserve: 82,
      hydration: 71,
      core_temp: 36.8,
      skin_temp: 33.4,
      wetness: 0.05,
      stamina: 80,
      sleep_pressure: 0.28,
      immune: 0.91,
      wounds: [],
      conditions: [],
      alive: true,
      cause_of_death: null,
    },
    inventory: [
      { item: "water_jar", qty: 1, condition: 0.9 },
      { item: "firewood", qty: 3 },
      { item: "dried_berries", qty: 4 },
      { item: "wool_coat", qty: 1, condition: 0.85 },
    ],
    phase: "awakening",
  },
  status: "running",
};

export const DEMO_EVENTS: Event[] = [
  {
    v: SCHEMA_VERSION,
    seq: 35,
    t_start: isoAt(0),
    t_end: isoAt(90),
    actor: "world",
    kind: "world",
    data: { weather: "clear", time_of_day: "dawn" },
    log_id: 100,
  },
  {
    v: SCHEMA_VERSION,
    seq: 36,
    t_start: isoAt(0),
    t_end: isoAt(90),
    actor: "world",
    kind: "fire",
    data: { state: "burning", x: 2.0, z: 0.7 },
    log_id: 100,
  },
  {
    v: SCHEMA_VERSION,
    seq: 37,
    t_start: isoAt(2),
    t_end: isoAt(18),
    actor: "resident",
    kind: "thought",
    data: {
      text: "The light through the north window looks softer than before. I want to check the hearth and then write down what I noticed at the river.",
    },
    log_id: 101,
  },
  {
    v: SCHEMA_VERSION,
    seq: 38,
    t_start: isoAt(6),
    t_end: isoAt(20),
    actor: "resident",
    kind: "walk",
    data: {
      waypoints: [
        { x: -1.7, z: -1.3 },
        { x: 0, z: -0.2 },
        { x: 1.5, z: 0.6 },
      ],
      speed: 1.2,
    },
    log_id: 102,
  },
  {
    v: SCHEMA_VERSION,
    seq: 39,
    t_start: isoAt(20),
    t_end: isoAt(36),
    actor: "resident",
    kind: "anim",
    data: { name: "tend_fire", station: "door" },
    log_id: 103,
  },
  {
    v: SCHEMA_VERSION,
    seq: 40,
    t_start: isoAt(22),
    t_end: isoAt(40),
    actor: "resident",
    kind: "body",
    data: {
      heart_rate: 79,
      breath_rate: 16,
      posture_openness: 0.74,
      heaviness: 0.18,
      muscle_tension: 0.31,
    },
    log_id: 103,
  },
  {
    v: SCHEMA_VERSION,
    seq: 41,
    t_start: isoAt(38),
    t_end: isoAt(54),
    actor: "resident",
    kind: "walk",
    data: {
      waypoints: [
        { x: 1.5, z: 0.6 },
        { x: 0, z: 0.2 },
        { x: -1.7, z: 0.6 },
      ],
      speed: 1.15,
    },
    log_id: 104,
  },
  {
    v: SCHEMA_VERSION,
    seq: 42,
    t_start: isoAt(54),
    t_end: isoAt(85),
    actor: "resident",
    kind: "anim",
    data: { name: "write_journal", station: "journal_table" },
    log_id: 105,
  },
  {
    v: SCHEMA_VERSION,
    seq: 43,
    t_start: isoAt(55),
    t_end: isoAt(85),
    actor: "resident",
    kind: "thought",
    data: {
      text: "The wood catches fast when stacked loosely. I should keep a dry bundle near the stove before the air turns colder.",
    },
    log_id: 105,
  },
  {
    v: SCHEMA_VERSION,
    seq: 44,
    t_start: isoAt(60),
    t_end: isoAt(90),
    actor: "world",
    kind: "world",
    data: { weather: "clear", time_of_day: "day" },
    log_id: 106,
  },
  {
    v: SCHEMA_VERSION,
    seq: 45,
    t_start: isoAt(86),
    t_end: isoAt(89),
    actor: "resident",
    kind: "gather",
    data: {
      target: "tall fibrous plants",
      gained: [{ item: "fibre", qty: 2 }],
      node_kind: "fibre_plant",
    },
    log_id: 107,
  },
];

export const DEMO_STATUS = {
  status: "running",
  phase: "awakening",
  day: 3,
  last_tick_at: isoAt(0),
  mode: "normal",
  world_day: 3,
  season: "spring",
};

export const DEMO_LOG_ENTRIES: LogEntry[] = [
  {
    id: 101,
    ts: isoAt(2),
    tick_id: 14,
    kind: "thought",
    category: "life",
    text: "The light through the north window looks softer than before. I want to check the hearth and then write down what I noticed at the river.",
    data: {
      intent: "Keep the cabin warm before morning tasks",
      expectation: "Embers will still be hot enough to catch fresh wood",
    },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 102,
    ts: isoAt(6),
    tick_id: 14,
    kind: "action",
    category: "life",
    text: "tend_fire — adding two split logs to the hearth",
    data: {
      type: "tend_fire",
      intent: "Prevent the fire from dying down while I write",
      expectation: "Cabin stays warm for the next two hours",
      outcome: "Flames rose steadily; warmth spread across the floor",
    },
    caused_by: 101,
    lang: "en",
    hidden: false,
  },
  {
    id: 103,
    ts: isoAt(22),
    tick_id: 14,
    kind: "outcome_review",
    category: "life",
    text: "The fire caught cleanly without much smoke.",
    data: {
      expectation_met: "yes",
      lesson: "Leaving space between logs lets the hearth catch faster.",
      feeling_description: "A steady warmth in my chest and looser shoulders.",
    },
    caused_by: 102,
    lang: "en",
    hidden: false,
  },
  {
    id: 104,
    ts: isoAt(38),
    tick_id: 15,
    kind: "lesson",
    category: "life",
    text: "Leaving space between logs lets the hearth catch faster.",
    data: { confidence: 0.85 },
    caused_by: 103,
    lang: "en",
    hidden: false,
  },
  {
    id: 105,
    ts: isoAt(54),
    tick_id: 15,
    kind: "journal",
    category: "life",
    text: "Day 3 morning. The river water runs clear past the reeds, and the thorn wall beyond the clearing seems unbroken. Keeping the stove fed early makes thinking much easier.",
    data: {
      title: "Morning notes by the hearth",
    },
    caused_by: 103,
    lang: "en",
    hidden: false,
  },
  {
    id: 106,
    ts: isoAt(58),
    tick_id: 15,
    kind: "organism_sample",
    category: "lab",
    text: "Organism tick sample #15",
    data: {
      valence: 0.41,
      arousal: 0.48,
      calm: 0.67,
    },
    caused_by: 103,
    lang: "en",
    hidden: false,
  },
];

export interface SearchHistoryItem {
  id: number;
  ts: string;
  tick_id: number | null;
  query: string;
  ok: boolean;
  status: number | null;
  results: Array<{ title: string; url: string }>;
  caused_by: number | null;
  /** Cached PT-BR translation of `query` from the Worker; null for en. */
  translated?: string | null;
}

export const DEMO_SEARCHES: SearchHistoryItem[] = [
  {
    id: 104,
    ts: isoAt(60),
    tick_id: 12,
    query: "how to keep a stove burning overnight",
    ok: true,
    status: 200,
    results: [
      { title: "Banking a fire for the night", url: "https://example.org/banking-a-fire" },
      { title: "Choosing slow-burning wood", url: "https://example.org/slow-burning-wood" },
    ],
    caused_by: 103,
  },
  {
    id: 88,
    ts: isoAt(-7200),
    tick_id: 7,
    query: "why is the water cold",
    ok: false,
    status: null,
    results: [],
    caused_by: null,
  },
];

export const DEMO_LISTS: Record<string, Array<Record<string, unknown>>> = {
  journal: [
    {
      id: 105,
      ts: isoAt(54),
      text: "Day 3 morning. The river water runs clear past the reeds, and the thorn wall beyond the clearing seems unbroken. Keeping the stove fed early makes thinking much easier.",
      text_pt:
        "Manhã do dia 3. A água do rio corre clara pelos juncos, e a parede de espinhos além da clareira parece contínua. Manter o fogão aceso cedo torna pensar muito mais fácil.",
    },
    {
      id: 92,
      ts: isoAt(-3600),
      text: "First evening by the mirror pool. The water reflected the sky so still I almost stepped in before realizing how cold it was.",
      text_pt:
        "Primeira noite junto ao lago espelho. A água refletia o céu tão imóvel que quase pisei nela antes de perceber o quão fria estava.",
    },
  ],
  memories: [
    {
      id: 31,
      ts: isoAt(-1800),
      content: "Boiling river water in the iron pot removes the metallic taste and stomach unease.",
      source: "observation:river",
      body_state: { heart_rate: 70, warmth: 36.7 },
    },
    {
      id: 24,
      ts: isoAt(-7200),
      content: "The terminal at the desk can search for articles about wild plants and shelter.",
      source: "https://en.wikipedia.org/wiki/Fire_making",
      body_state: { heart_rate: 76, warmth: 36.8 },
    },
  ],
  ideas: [
    {
      id: 12,
      ts: isoAt(-900),
      text: "Does the river pass underneath the thorn edge, or does it turn?",
      status: "open",
      kind: "question",
    },
    {
      id: 11,
      ts: isoAt(-2400),
      text: "Stacking dry pine twigs beside the hearth before dusk",
      status: "explored",
      kind: "idea",
    },
  ],
  dreams: [
    {
      id: 5,
      ts: isoAt(-14400),
      text: "A quiet hallway of trees where every branch held a small warm lamp.",
      spawned_question: "Why did the lamps feel familiar even though I have never seen a street?",
    },
  ],
  beliefs: [
    {
      id: 7,
      ts: isoAt(-600),
      hypothesis:
        "I am alone in this valley, and my continuity depends on tending shelter and water.",
      confidence: 0.78,
      evidence: "Three days of walking the clearing and river bank with no other footprints.",
    },
  ],
  organism: [
    {
      id: 15,
      ts: isoAt(55),
      tick_id: 15,
      organism: {
        valence: 0.41,
        arousal: 0.48,
        reward_anticipation: 0.52,
        stress_load: 0.19,
        bonding: 0.12,
        vigilance: 0.34,
        calm: 0.67,
        comfort: 0.72,
        stability: 0.78,
        info_hunger: 0.61,
        expression_pressure: 0.44,
        social_deprivation: 0.36,
        mental_fatigue: 0.21,
        rest_need: 0.24,
        restlessness: 0.29,
        coherence_need: 0.55,
        pain: 0.03,
        tension: 0.22,
      },
      physiology: DEMO_SNAPSHOT.resident.body,
      emotion_top3: [
        { label: "curious_calm", weight: 0.68 },
        { label: "quiet_wonder", weight: 0.44 },
        { label: "mild_solitude", weight: 0.27 },
      ],
    },
  ],
  appraisals: [
    {
      id: 15,
      ts: isoAt(22),
      stimulus: "tend_fire succeeded cleanly",
      prediction_error: 0.12,
      appraisal: {
        novelty: 0.25,
        pleasantness: 0.64,
        goal_relevance: 0.82,
        goal_congruence: 0.79,
        predictedness: 0.88,
        controllability: 0.91,
        agency: "self",
        self_compatibility: 0.7,
        social_relevance: 0.05,
        threat: 0.08,
        loss: 0.02,
        vastness_beauty: 0.31,
        contamination: 0.0,
        anticipation: 0.54,
      },
    },
  ],
  decisions: [
    {
      id: 14,
      ts: isoAt(6),
      action_type: "tend_fire",
      intent: "Prevent the fire from dying down while I write",
      expectation: "Cabin stays warm for the next two hours",
      outcome: "Flames rose steadily; warmth spread across the floor",
      prediction_error: 0.12,
    },
    {
      id: 15,
      ts: isoAt(54),
      action_type: "write_journal",
      intent: "Record observations from the river and hearth",
      expectation: "Clarify what to explore next",
      outcome: "Saved journal entry #105",
      prediction_error: 0.08,
    },
  ],
  traces: [
    {
      id: 201,
      ts: isoAt(52),
      role: "resident",
      provider: "groq",
      model: "llama-3.3-70b-versatile",
      tokens_in: 1420,
      tokens_out: 238,
      latency_ms: 840,
      status: "ok",
      system:
        "[WHO YOU ARE] ... (Resident-facing prompt only; zero hidden numbers or emotion labels)",
      prompt: "[YOUR BODY RIGHT NOW] Steady warmth in your chest, light breath...",
      response: '{"action":{"type":"write_journal","thought":"The wood catches fast..."}}',
    },
  ],
  tools: [
    {
      id: 88,
      ts: isoAt(-3200),
      tool: "web_search",
      query: "how to boil water safely wilderness",
      status_code: 200,
      bytes: 18420,
      ssrf_decision: "allowed",
    },
  ],
  errors: [],
};

export const DEMO_GOVERNOR = {
  mode: "normal",
  db_size_bytes: 18_420_000,
  size: {
    bytes: 18_420_000,
    mb: 17.57,
    limit_mb: 500,
    percent: 3.5,
    status: "ok",
  },
  usage: [
    { tool: "llm_resident", count: 48, cap: 288 },
    { tool: "llm_interpreter", count: 16, cap: 150 },
    { tool: "web_search", count: 4, cap: 30 },
    { tool: "translate_server", count: 2, cap: 100 },
  ],
};

export const DEMO_CONTEXT: ContextResponse = {
  entry: DEMO_LOG_ENTRIES[2]!,
  causes: [DEMO_LOG_ENTRIES[0]!, DEMO_LOG_ENTRIES[1]!],
  consequences: [
    { ...DEMO_LOG_ENTRIES[3]!, depth: 1 },
    { ...DEMO_LOG_ENTRIES[4]!, depth: 1 },
  ],
  body: {
    id: 15,
    ts: isoAt(22),
    tick_id: 14,
    organism: DEMO_LISTS["organism"]![0]!["organism"],
    physiology: DEMO_SNAPSHOT.resident.body,
    emotion_top3: DEMO_LISTS["organism"]![0]!["emotion_top3"],
  },
  trace_refs: {
    llm_traces: [{ id: 201, provider: "groq", model: "llama-3.3-70b-versatile" }],
    tool_calls: [],
    decisions: [{ id: 14, action_type: "tend_fire" }],
  },
};
