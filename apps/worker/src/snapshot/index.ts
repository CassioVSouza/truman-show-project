import {
  Event,
  MAX_REPLAY_SNAPSHOTS,
  ReplaySnapshot,
  Snapshot,
  type LiveFeed,
  type InventoryItem,
} from "@truman/contracts";
import { vitals } from "@truman/body";
import {
  placesOf,
  plotsOf,
  structuresOf,
  dayIndex,
  fireState,
  fireTimeline,
  seasonAt,
  timeOfDay,
  weatherAt,
} from "@truman/world";
import { publicFireId } from "../tick/fire-events";
import { physiologyNow } from "../tick/senses";
import { worldTimeAt, type MindState } from "../tick/state";

export interface SnapshotSource {
  tickId: number;
  started: Date;
  tickMinutes: number;
  mind: MindState;
  mode: string;
  status: string;
  phase: string;
  lastTickAt: unknown;
  nextTickAt?: number;
  nextDecisionAt?: number | null;
  replaySnapshots?: ReplaySnapshot[];
}

export type SnapshotPublisher = (source: SnapshotSource) => Promise<void>;
export type SnapshotWriter = (feed: LiveFeed) => Promise<void>;
export type SnapshotEventReader = (from: Date, until: Date) => Promise<unknown>;

const REPLAY_LOOKBACK_MS = 30 * 60_000;

function isoDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

const animationNames = new Set([
  "thinking",
  "read",
  "write",
  "rest",
  "make_fire",
  "tend_fire",
  "cook",
  "boil_water",
  "work",
]);

/** Keep narration in the dynamic log so takedowns apply even to old static deployments. */
function publicEvents(raw: unknown): Event[] {
  if (!Array.isArray(raw)) throw new Error("snapshot event query returned an invalid response");
  const events: Event[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    if (row.log_id !== null && row.entry?.hidden !== false) continue;

    let kind: string = row.kind;
    let data: unknown = row.data;
    if (kind === "thought") {
      kind = "anim";
      data = { name: "thinking" };
    } else if (kind === "journal") {
      kind = "anim";
      data = { name: "write", station: "journal_table" };
    } else if (kind === "web_visit") {
      kind = "anim";
      data = { name: "read" };
    } else if (kind === "dream" || (kind === "anim" && !animationNames.has(row.data?.name))) {
      continue;
    } else if (kind === "status") {
      data = { status: row.data?.status };
    }

    const parsed = Event.safeParse({
      v: row.v,
      seq: row.seq,
      t_start: isoDate(row.t_start),
      t_end: isoDate(row.t_end),
      actor: row.actor,
      kind,
      data,
      log_id: row.log_id,
    });
    if (parsed.success) events.push(parsed.data);
  }
  return events.sort((a, b) => a.seq - b.seq);
}

function publicInventory(inventory: InventoryItem[]): InventoryItem[] {
  return inventory.map(({ item, qty, condition, props }) => {
    const fill = props?.["fill"];
    const quality = props?.["quality"];
    const worn = props?.["worn"];
    return {
      item,
      qty,
      condition,
      props: {
        ...(typeof fill === "number" ? { fill } : {}),
        ...(quality === "clean" || quality === "river" || quality === "pool" || quality === "boiled"
          ? { quality }
          : {}),
        ...(typeof worn === "boolean" ? { worn } : {}),
      },
    };
  });
}

function publicFires(mind: MindState, clock: number): Snapshot["world"]["entities"] {
  const { world, actionFireStart } = mind;
  // A committed macro-action can be ahead of the viewer. Start with its fuel at action time
  // and replay only transitions that have happened by the beginning of this snapshot.
  const start =
    actionFireStart && actionFireStart.t <= clock && clock < world.t
      ? { ...world, ...actionFireStart }
      : world;
  const transitions = new Map(
    start === world
      ? []
      : fireTimeline(start, clock).map(({ fire, state }) => [fire.id, state] as const),
  );
  return start.fires
    .filter((fire) => fire.hearth || fire.litAt <= clock)
    .map((fire) => ({
      id: publicFireId(fire),
      type: "fire",
      x: fire.x,
      z: fire.z,
      appearance: {
        state: transitions.get(fire.id) ?? (fire.litAt <= clock ? fireState(fire, clock) : "out"),
      },
    }));
}

export function projectReplaySnapshot(
  mind: MindState,
  started: Date,
  status: string,
): ReplaySnapshot {
  const { world } = mind;
  const clock = Math.min(world.t, worldTimeAt(mind, started.getTime()));
  return {
    generated_at: started.toISOString(),
    status,
    world: {
      weather: weatherAt(world, clock).kind,
      time_of_day: timeOfDay(world, clock),
      entities: publicFires(mind, clock),
    },
    resident: {
      pose: mind.pos,
      station: mind.station,
      body: physiologyNow(mind),
      vitals: { alive: mind.body.alive, cause_of_death: mind.body.cause_of_death },
    },
  };
}

/** Read only recent, well-formed anchors. The KV value comes from prior successful ticks. */
export function retainReplaySnapshots(raw: unknown, latest: ReplaySnapshot): ReplaySnapshot[] {
  const now = Date.parse(latest.generated_at);
  const cutoff = now - REPLAY_LOOKBACK_MS;
  const recent = Array.isArray(raw) ? raw.slice(-(MAX_REPLAY_SNAPSHOTS - 1)) : [];
  const snapshots: ReplaySnapshot[] = [];
  for (const value of recent) {
    const result = ReplaySnapshot.safeParse(value);
    if (!result.success) continue;
    const at = Date.parse(result.data.generated_at);
    if (at >= cutoff && at < now) snapshots.push(result.data);
  }
  return [...snapshots, latest];
}

export function createSnapshotPublisher(
  readEvents: SnapshotEventReader,
  write: SnapshotWriter,
): SnapshotPublisher {
  return async (source) => {
    const { tickId, started, tickMinutes, mind, mode, status, phase, lastTickAt } = source;
    const windowMs = tickMinutes * 60_000;
    const startMs = started.getTime();
    const until = new Date(startMs + windowMs);
    const events = publicEvents(
      await readEvents(new Date(Math.max(startMs - REPLAY_LOOKBACK_MS, mind.born_ms)), until),
    );
    const world = mind.world;
    const clock = Math.min(world.t, worldTimeAt(mind, startMs));
    const anchor = source.replaySnapshots?.at(-1);
    const display =
      anchor?.generated_at === started.toISOString() && anchor.status === status
        ? anchor
        : projectReplaySnapshot(mind, started, status);
    const snapshot = Snapshot.parse({
      ...display,
      v: world.v,
      seq: tickId,
      world: {
        ...display.world,
        seed: world.seed,
        places: placesOf(world).map((p) => ({
          id: p.id,
          type: p.type,
          x: p.x,
          z: p.z,
          radius: p.radius,
        })),
        entities: [
          ...display.world.entities,
          ...world.nodes.map((node) => ({
            id: node.id,
            type: node.kind,
            x: node.x,
            z: node.z,
            appearance: { amount: node.amount },
          })),
          // Slice B: only what a spectator could see. `care` and other hidden plot state stay out.
          ...structuresOf(world).map((s) => ({
            id: s.id,
            type: "structure",
            x: s.x,
            z: s.z,
            appearance: { kind: s.kind, integrity: s.integrity },
          })),
          ...plotsOf(world).map((p) => ({
            id: p.id,
            type: "plot",
            x: p.x,
            z: p.z,
            appearance: { crop: p.crop, growth: p.growth, health: p.health },
          })),
        ],
      },
      resident: {
        ...display.resident,
        vitals: vitals(mind.body),
        inventory: publicInventory(mind.inventory),
        phase,
      },
    });
    await write({
      snapshot,
      events,
      replay_snapshots: source.replaySnapshots,
      status: {
        status,
        phase,
        day: Math.floor(clock / 1440) + 1,
        last_tick_at: isoDate(lastTickAt),
        next_tick_at:
          source.nextTickAt === undefined ? undefined : new Date(source.nextTickAt).toISOString(),
        next_decision_at:
          source.nextDecisionAt == null
            ? source.nextDecisionAt
            : new Date(source.nextDecisionAt).toISOString(),
        mode,
        world_day: dayIndex(world, clock) + 1,
        season: seasonAt(clock),
      },
    });
  };
}
