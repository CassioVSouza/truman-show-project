import { vitals } from "@truman/body";
import type { Rpc } from "../api";
import { DEFAULT_GOVERNOR, type Lease } from "../governor";
import { physiologyNow } from "./senses";
import { genesis } from "./state";

export type StartResult = "started" | "already_started" | "busy";
/** Decision 72: one-time second life. `not_dead` while the Resident lives; `already_used` after the one allowed new life. */
export type NewLifeResult = "started" | "busy" | "not_dead" | "already_used";

/** Initializes at most one Resident. The shared lease also protects the tick's parallel state reads. */
export async function startResident(
  db: Rpc,
  lease: Lease,
  now: () => Date = () => new Date(),
  timeScale = DEFAULT_GOVERNOR.timeScale,
): Promise<StartResult> {
  const r = await genesisRpc(db, lease, now, timeScale, "admin_start_resident");
  if (r === "started" || r === "already_started" || r === "busy") return r;
  throw new Error("Unexpected Resident initialization result");
}

/** Decision 72: starts a NEW Resident from zero, only after the current one is dead, and only once in total. */
export async function startNewLife(
  db: Rpc,
  lease: Lease,
  now: () => Date = () => new Date(),
  timeScale = DEFAULT_GOVERNOR.timeScale,
): Promise<NewLifeResult> {
  const r = await genesisRpc(db, lease, now, timeScale, "admin_new_life");
  if (r === "started" || r === "busy" || r === "not_dead" || r === "already_used") return r;
  throw new Error("Unexpected new life result");
}

async function genesisRpc(
  db: Rpc,
  lease: Lease,
  now: () => Date,
  timeScale: number,
  fn: "admin_start_resident" | "admin_new_life",
): Promise<unknown> {
  const holder = `genesis-${crypto.randomUUID()}`;
  if (!(await lease.acquire(holder, now(), DEFAULT_GOVERNOR.leaseTtlMs))) return "busy";

  try {
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    const born = now();
    const mind = genesis(seed, born.getTime(), timeScale);
    mind.physiology = physiologyNow(mind);
    return await db.rpc(fn, {
      p_holder: holder,
      p_born_at: born.toISOString(),
      p_mind: mind,
      p_vitals: vitals(mind.body),
    });
  } finally {
    await lease.release(holder).catch(() => undefined);
  }
}
