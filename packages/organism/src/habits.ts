// Mind slice C (decisions 52/53/66): hidden habits. Pure, deterministic, no I/O.
// A habit forms from the same action repeated in a similar context, strengthens with repetition and fades
// without it. It biases action selection ONLY through the hidden layer: a vague unnamed bodily pull
// (`habitUrge`, no pattern, no number) and a numeric `habitBias` for worker-side tie-breaking/fallback.
// The Resident never sees a habit name, strength, count or label (hard rule 2). Nothing is seeded and no
// action or topic is excluded: ANY action key can become a habit. Rows are never deleted (hard rule 6);
// strength is stored as of `last_seen_t` and decayed lazily, so idle habits cost nothing per tick.
import { clamp, hash32, strHash, unitAt } from "./rng";

export interface Habit {
  id: number;
  /** World minutes of first occurrence. */
  created_t: number;
  /** What was done (opaque action key chosen by the caller, e.g. "eat" or "walk:river"). */
  pattern: string;
  /** Coarse context key, fields joined by "|" (see `habitContext`). */
  context: string;
  times_seen: number;
  /** Strength 0..1 as of `last_seen_t` (use `effectiveStrength` for "now"). */
  strength: number;
  last_seen_t: number;
  /** Always true: never shown to the Resident. */
  hidden: true;
}

export interface HabitState {
  habits: Habit[];
  next_id: number;
}

export interface HabitConfig {
  /** Fraction of the remaining headroom gained per spaced repeat: diminishing returns. */
  gain: number;
  /** Strength given at the first sighting. */
  initial: number;
  /** Repeats closer together than this (world minutes) count as seen but add no strength. */
  min_gap_min: number;
  /** Decay time constant without repetition (world minutes). Default about 6 days. */
  decay_tau_min: number;
  /** Habits below this effective strength exert no pull. */
  active_threshold: number;
  /** Multiplier from effective strength to selection bias. */
  bias_scale: number;
  /** Minimum context similarity (0..1) for a habit to apply. */
  min_similarity: number;
  /** Pull above which the vague urge is voiced. */
  urge_threshold: number;
  /** Selection weight added per unit of pull (base weight per candidate is 1). */
  pick_weight: number;
}

export const DEFAULT_HABIT_CONFIG: HabitConfig = {
  gain: 0.12,
  initial: 0.04,
  min_gap_min: 20,
  decay_tau_min: 8640,
  active_threshold: 0.15,
  bias_scale: 1,
  min_similarity: 0.5,
  urge_threshold: 0.25,
  pick_weight: 4,
};

export function newHabitState(): HabitState {
  return { habits: [], next_id: 1 };
}

/** Idempotent loader for saved blobs: absent or malformed becomes empty; valid rows are kept as-is. */
export function migrateHabits(raw: unknown): HabitState {
  if (!raw || typeof raw !== "object") return newHabitState();
  const r = raw as Partial<HabitState>;
  const habits = (Array.isArray(r.habits) ? r.habits : []).filter(
    (h): h is Habit =>
      !!h &&
      typeof h.pattern === "string" &&
      typeof h.context === "string" &&
      typeof h.strength === "number" &&
      typeof h.last_seen_t === "number",
  );
  const maxId = habits.reduce((m, h) => Math.max(m, typeof h.id === "number" ? h.id : 0), 0);
  const next = typeof r.next_id === "number" && r.next_id > maxId ? r.next_id : maxId + 1;
  return { habits, next_id: Math.max(1, next) };
}

/** Builds a coarse context key from named parts (order matters; keep it stable in the caller). */
export function habitContext(parts: readonly (string | number | null | undefined)[]): string {
  return parts.map((p) => String(p ?? "-").replace(/\|/g, "/")).join("|");
}

/** Fraction of matching fields (1 = identical). */
export function contextSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const x = a.split("|");
  const y = b.split("|");
  const n = Math.max(x.length, y.length);
  let same = 0;
  for (let i = 0; i < n; i++) if (x[i] !== undefined && x[i] === y[i]) same++;
  return n === 0 ? 0 : same / n;
}

/** Strength at world minute `t` after lazy exponential decay. */
export function effectiveStrength(
  h: Habit,
  t: number,
  cfg: HabitConfig = DEFAULT_HABIT_CONFIG,
): number {
  const dt = Math.max(0, t - h.last_seen_t);
  return h.strength * Math.exp(-dt / cfg.decay_tau_min);
}

/** Records one performed action. Same pattern + identical context strengthens; otherwise a new habit starts. */
export function observeAction(
  state: HabitState,
  pattern: string,
  context: string,
  t: number,
  cfg: HabitConfig = DEFAULT_HABIT_CONFIG,
): HabitState {
  const i = state.habits.findIndex((h) => h.pattern === pattern && h.context === context);
  if (i < 0) {
    const h: Habit = {
      id: state.next_id,
      created_t: t,
      pattern,
      context,
      times_seen: 1,
      strength: cfg.initial,
      last_seen_t: t,
      hidden: true,
    };
    return { habits: [...state.habits, h], next_id: state.next_id + 1 };
  }
  const old = state.habits[i]!;
  const spaced = t - old.last_seen_t >= cfg.min_gap_min;
  const next: Habit = { ...old, times_seen: old.times_seen + 1 };
  if (spaced) {
    const cur = effectiveStrength(old, t, cfg);
    next.strength = clamp(cur + cfg.gain * (1 - cur), 0, 1);
    next.last_seen_t = t;
  }
  const habits = state.habits.slice();
  habits[i] = next;
  return { habits, next_id: state.next_id };
}

export interface HabitPull {
  pattern: string;
  pull: number;
}

/** Hidden pull per pattern in this context (strongest matching habit per pattern; empty when nothing is active). */
export function habitBias(
  state: HabitState,
  context: string,
  t: number,
  cfg: HabitConfig = DEFAULT_HABIT_CONFIG,
): HabitPull[] {
  const best = new Map<string, number>();
  for (const h of state.habits) {
    const sim = contextSimilarity(h.context, context);
    if (sim < cfg.min_similarity) continue;
    const s = effectiveStrength(h, t, cfg) * sim;
    if (s < cfg.active_threshold) continue;
    const pull = s * cfg.bias_scale;
    if (pull > (best.get(h.pattern) ?? 0)) best.set(h.pattern, pull);
  }
  return [...best]
    .map(([pattern, pull]) => ({ pattern, pull }))
    .sort((a, b) => b.pull - a.pull || (a.pattern < b.pattern ? -1 : 1));
}

/**
 * Deterministic selection among candidate action keys (worker fallback / tie-break). Base weight 1 each,
 * plus habit pull; seeded draw from (seed, counter). With no habits it is a plain uniform pick.
 */
export function pickWithHabit(
  candidates: readonly string[],
  state: HabitState,
  context: string,
  t: number,
  seed: number,
  counter: number,
  cfg: HabitConfig = DEFAULT_HABIT_CONFIG,
): string | null {
  if (candidates.length === 0) return null;
  const pulls = new Map(habitBias(state, context, t, cfg).map((p) => [p.pattern, p.pull]));
  const w = candidates.map((c) => 1 + cfg.pick_weight * (pulls.get(c) ?? 0));
  const total = w.reduce((a, b) => a + b, 0);
  let r = unitAt(hash32(seed, strHash("habit")), counter) * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= w[i]!;
    if (r < 0) return candidates[i]!;
  }
  return candidates[candidates.length - 1]!;
}

// Unnamed urges: they never say which action, so the Resident cannot read a habit off them.
const HABIT_URGES: readonly (readonly string[])[] = [
  [
    "Your hands drift as if they already know what comes next.",
    "A faint, familiar pull settles in your limbs.",
    "Your body leans a little toward the usual way of things.",
  ],
  [
    "Your body starts to move before you have decided anything.",
    "A well-worn pull tugs at your hands and feet.",
    "An easy, practised pull guides your weight forward.",
  ],
  [
    "Your limbs lean hard into a motion they have made many times.",
    "A deep, practised pull moves your hands before you think.",
    "Your body is already half-way into its old routine.",
  ],
];

/** Vague bodily pull when a habit is strongly active here, else null. Sentence only: no pattern, no number. */
export function habitUrge(
  state: HabitState,
  context: string,
  t: number,
  seed: number,
  cfg: HabitConfig = DEFAULT_HABIT_CONFIG,
): string | null {
  const top = habitBias(state, context, t, cfg)[0];
  if (!top || top.pull < cfg.urge_threshold) return null;
  const grade = top.pull >= 0.7 ? 2 : top.pull >= 0.45 ? 1 : 0;
  const bank = HABIT_URGES[grade]!;
  const window = Math.floor(t / 180);
  return bank[hash32(seed, hash32(strHash(context), window)) % bank.length]!;
}
