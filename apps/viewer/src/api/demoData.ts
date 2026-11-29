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
      {
        id: "structure_1",
        type: "structure",
        x: -3.2,
        z: 3.4,
        appearance: { kind: "lean_to", integrity: 0.85 },
      },
      {
        id: "structure_2",
        type: "structure",
        x: 4.6,
        z: 3.2,
        appearance: { kind: "windbreak", integrity: 0.5 },
      },
      {
        id: "structure_3",
        type: "structure",
        x: 5.2,
        z: -2.0,
        appearance: { kind: "cairn", integrity: 1 },
      },
      {
        id: "structure_4",
        type: "structure",
        x: -5.0,
        z: -3.0,
        appearance: { kind: "lean_to", integrity: 0 },
      },
      {
        id: "plot_1",
        type: "plot",
        x: 0.6,
        z: 4.4,
        appearance: { crop: "roots", growth: 0.1, health: 1 },
      },
      {
        id: "plot_2",
        type: "plot",
        x: 1.7,
        z: 4.4,
        appearance: { crop: "herbs", growth: 0.6, health: 1 },
      },
      {
        id: "plot_3",
        type: "plot",
        x: 2.8,
        z: 4.4,
        appearance: { crop: "berries", growth: 1, health: 1 },
      },
      {
        id: "plot_4",
        type: "plot",
        x: 3.9,
        z: 4.4,
        appearance: { crop: "nuts", growth: 0.5, health: 0 },
      },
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

const RAW_LOG_ENTRIES: LogEntry[] = [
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
  {
    id: 107,
    ts: isoAt(60),
    tick_id: 15,
    kind: "action",
    category: "life",
    text: "demo",
    data: { action: { type: "move_to", station: "river" } },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 108,
    ts: isoAt(62),
    tick_id: 15,
    kind: "action",
    category: "life",
    text: "demo",
    data: { action: { type: "fish" } },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 109,
    ts: isoAt(64),
    tick_id: 15,
    kind: "craft",
    category: "life",
    text: "demo",
    data: { item: "cord" },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 110,
    ts: isoAt(66),
    tick_id: 15,
    kind: "dream",
    category: "life",
    text: "demo",
    data: {},
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 111,
    ts: isoAt(68),
    tick_id: 15,
    kind: "memory_fade",
    category: "life",
    text: "demo",
    data: { revived: true },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 130,
    ts: isoAt(71),
    tick_id: 16,
    kind: "note",
    category: "life",
    text: "The river is clearer after rain. Berries are ripe near the old tree.",
    data: { title: "River", note_id: 1 },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 131,
    ts: isoAt(74),
    tick_id: 16,
    kind: "map",
    category: "life",
    text: "Cabin at the middle. River to the east. Lean-to to the south-west.",
    data: { title: "Where things are", note_id: 2 },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 132,
    ts: isoAt(76),
    tick_id: 16,
    kind: "draft",
    category: "life",
    text: "I wish someone could hear this. It stays here.",
    data: { to: null, sent: false, note_id: 3 },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 133,
    ts: isoAt(78),
    tick_id: 16,
    kind: "build",
    category: "life",
    text: "Raised a lean-to from branches and bark.",
    data: { item: "lean_to", structure: "structure_1" },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 134,
    ts: isoAt(80),
    tick_id: 16,
    kind: "garden",
    category: "life",
    text: "Planted roots in a small plot.",
    data: { plot: "plot_1", item: "roots" },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 112,
    ts: isoAt(70),
    tick_id: 15,
    kind: "action",
    category: "life",
    text: "demo",
    data: { action: { type: "eat", item: "berries" } },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 113,
    ts: isoAt(71),
    tick_id: 15,
    kind: "question",
    category: "life",
    text: "Does the river pass underneath the thorn edge, or does it turn?",
    data: {},
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 114,
    ts: isoAt(74),
    tick_id: 15,
    kind: "idea",
    category: "life",
    text: "Follow the river along the thorn edge to see where it turns.",
    data: {},
    caused_by: 113,
    lang: "en",
    hidden: false,
  },
  {
    id: 115,
    ts: isoAt(76),
    tick_id: 15,
    kind: "belief",
    category: "life",
    text: "Dry pine twigs catch fire faster than green wood.",
    data: { confidence: 0.8 },
    caused_by: 104,
    lang: "en",
    hidden: false,
  },
  {
    id: 116,
    ts: isoAt(78),
    tick_id: 15,
    kind: "goal",
    category: "life",
    text: "Keep dry pine twigs beside the hearth before dusk.",
    data: {},
    caused_by: 115,
    lang: "en",
    hidden: false,
  },
  {
    id: 117,
    ts: isoAt(80),
    tick_id: 15,
    kind: "belief",
    category: "life",
    text: "The hearth burns best when logs are crowded together.",
    data: { confidence: 0.4, superseded_by: 115 },
    caused_by: null,
    lang: "en",
    hidden: false,
  },
  {
    id: 118,
    ts: isoAt(82),
    tick_id: 15,
    kind: "thought",
    category: "life",
    text: "The river runs clear past the reeds and the thorn edge looks unbroken.",
    data: {},
    caused_by: null,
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

const RAW_SEARCHES: SearchHistoryItem[] = [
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

const RAW_LISTS: Record<string, Array<Record<string, unknown>>> = {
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

/** Plain Portuguese for the demo strings, so the PT-BR demo never falls back to English. */
const DEMO_PT: Record<string, string> = {
  "The light through the north window looks softer than before. I want to check the hearth and then write down what I noticed at the river.":
    "A luz pela janela norte parece mais suave que antes. Quero ver a lareira e depois anotar o que notei no rio.",
  "tend_fire — adding two split logs to the hearth":
    "tend_fire — colocando dois toros rachados na lareira",
  "The fire caught cleanly without much smoke.": "O fogo pegou limpo, sem muita fumaça.",
  "Leaving space between logs lets the hearth catch faster.":
    "Deixar espaço entre os toros faz a lareira pegar mais rápido.",
  "Day 3 morning. The river water runs clear past the reeds, and the thorn wall beyond the clearing seems unbroken. Keeping the stove fed early makes thinking much easier.":
    "Manhã do dia 3. A água do rio corre clara pelos juncos, e a parede de espinhos além da clareira parece contínua. Manter o fogão aceso cedo torna pensar muito mais fácil.",
  "Organism tick sample #15": "Amostra do organismo, ciclo #15",
  demo: "demonstração",
  "The river is clearer after rain. Berries are ripe near the old tree.":
    "O rio fica mais claro depois da chuva. As frutinhas estão maduras perto da árvore velha.",
  "Cabin at the middle. River to the east. Lean-to to the south-west.":
    "Cabana no meio. Rio a leste. Abrigo de galhos a sudoeste.",
  "I wish someone could hear this. It stays here.":
    "Queria que alguém pudesse ouvir isto. Fica só aqui.",
  "Raised a lean-to from branches and bark.": "Ergui um abrigo com galhos e casca.",
  "Planted roots in a small plot.": "Plantei raízes num pequeno canteiro.",
  "Does the river pass underneath the thorn edge, or does it turn?":
    "O rio passa por baixo da borda de espinhos, ou faz uma curva?",
  "Follow the river along the thorn edge to see where it turns.":
    "Seguir o rio ao longo da borda de espinhos para ver onde ele faz a curva.",
  "Dry pine twigs catch fire faster than green wood.":
    "Gravetos secos de pinheiro pegam fogo mais rápido que madeira verde.",
  "Keep dry pine twigs beside the hearth before dusk.":
    "Deixar gravetos secos de pinheiro ao lado da lareira antes do anoitecer.",
  "The hearth burns best when logs are crowded together.":
    "A lareira queima melhor quando os toros ficam juntos.",
  "The river runs clear past the reeds and the thorn edge looks unbroken.":
    "O rio corre claro pelos juncos e a borda de espinhos parece contínua.",
  "how to keep a stove burning overnight": "como manter um fogão aceso durante a noite",
  "why is the water cold": "por que a água é fria",
  "how to boil water safely wilderness": "como ferver água com segurança na natureza",
  "Boiling river water in the iron pot removes the metallic taste and stomach unease.":
    "Ferver a água do rio na panela de ferro tira o gosto metálico e o mal-estar no estômago.",
  "The terminal at the desk can search for articles about wild plants and shelter.":
    "O terminal na escrivaninha pode buscar artigos sobre plantas silvestres e abrigo.",
  "Stacking dry pine twigs beside the hearth before dusk":
    "Empilhar gravetos secos de pinheiro ao lado da lareira antes do anoitecer",
  "A quiet hallway of trees where every branch held a small warm lamp.":
    "Um corredor silencioso de árvores onde cada galho segurava uma pequena lamparina quente.",
  "Why did the lamps feel familiar even though I have never seen a street?":
    "Por que as lamparinas pareciam familiares, se nunca vi uma rua?",
  "I am alone in this valley, and my continuity depends on tending shelter and water.":
    "Estou sozinho neste vale, e minha continuidade depende de cuidar do abrigo e da água.",
  "Three days of walking the clearing and river bank with no other footprints.":
    "Três dias andando pela clareira e pela margem do rio sem outras pegadas.",
};
const ptOf = (en: string): string | null => DEMO_PT[en] ?? null;

export const DEMO_LOG_ENTRIES: Array<LogEntry & { translated?: string | null }> =
  RAW_LOG_ENTRIES.map((e) => ({ ...e, translated: ptOf(e.text) }));

export const DEMO_SEARCHES: SearchHistoryItem[] = RAW_SEARCHES.map((s) => ({
  ...s,
  translated: ptOf(s.query),
}));

export const DEMO_LISTS: Record<string, Array<Record<string, unknown>>> = Object.fromEntries(
  Object.entries(RAW_LISTS).map(([name, items]) => [
    name,
    items.map((it) => {
      const en = it["text"] ?? it["content"] ?? it["hypothesis"];
      const pt = typeof en === "string" ? ptOf(en) : null;
      return pt && it["translated"] === undefined && it["text_pt"] === undefined
        ? { ...it, translated: pt }
        : it;
    }),
  ]),
);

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
