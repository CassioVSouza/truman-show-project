// World slice A wiring (decisions 52-53): craft/repair skill practice, log entries, migration through readMind.
import { extraNodesOf, invAdd, invCount, placesOf } from "@truman/world";
import { describe, expect, test } from "vitest";
import { stubTools } from "../tools";
import { executeAction } from "./engine";
import { genesis, readMind } from "./state";
import { SimDb, simulate, makeAgent } from "./testkit";

const SEED = 2489842540;
const BORN = Date.parse("2026-11-26T19:30:00Z");
const base = { thought: "Hands.", intent: "Make a line.", expectation: "A cord." };

describe("craft and repair practise the crafting skill", () => {
  test("craft succeeds, consumes inputs, and raises crafting", async () => {
    const m = genesis(SEED, BORN);
    m.inventory = invAdd(m.inventory, "fibre", 3);
    const before = m.skills["crafting"] ?? 0;
    const { mind, out } = await executeAction(
      m,
      { type: "craft", target: "cordage", ...base, minutes: 12 } as never,
      stubTools,
      { menu: new Set(["craft"]), search: false, fetch: false },
    );
    expect(out.ok).toBe(true);
    expect(out.facts.work).toBe("craft");
    expect(invCount(mind.inventory, "cordage")).toBe(1);
    expect(mind.skills["crafting"] ?? 0).toBeGreaterThan(before);
  });
});

describe("craft/repair/break log entries", () => {
  test("a crafted item is logged as kind craft with the item", async () => {
    const db = new SimDb();
    const m = genesis(7, Date.parse("2026-03-01T06:30:00Z"));
    m.inventory = invAdd(m.inventory, "fibre", 3);
    db.kv["mind"] = m;
    let first = true;
    await simulate({
      days: 0.05,
      db,
      providers: (d) => [
        makeAgent(d, {
          policy: () => {
            const a = first
              ? { type: "craft", target: "cordage", ...base }
              : { type: "think", ...base };
            first = false;
            return a;
          },
        }),
      ],
    });
    const logs = db.payloads.flatMap((p) => p.log_entries ?? []);
    const crafted = logs.filter((e) => e["kind"] === "craft");
    expect(crafted).toHaveLength(1);
    expect((crafted[0]!["data"] as { item: string }).item).toBe("cordage");
  });
});

async function runFirst(m: ReturnType<typeof genesis>, action: Record<string, unknown>) {
  const db = new SimDb();
  db.kv["mind"] = m;
  let first = true;
  await simulate({
    days: 0.05,
    db,
    providers: (d) => [
      makeAgent(d, {
        policy: () => {
          const a = first ? { ...action, ...base } : { type: "think", ...base };
          first = false;
          return a;
        },
      }),
    ],
  });
  return db.payloads.flatMap((p) => p.log_entries ?? []);
}

describe("break and repair log entries", () => {
  test("a tool that wears out writes a break entry", async () => {
    const m = genesis(7, Date.parse("2026-03-01T06:30:00Z"));
    m.inventory = invAdd(m.inventory, "flint_steel", 1).map((s) =>
      s.item === "flint_steel" ? { ...s, condition: 0.005 } : s,
    );
    m.inventory = invAdd(m.inventory, "tinder", 2);
    m.inventory = invAdd(m.inventory, "firewood", 4);
    const logs = await runFirst(m, { type: "make_fire" });
    const broke = logs.filter((e) => e["kind"] === "break");
    expect(broke).toHaveLength(1);
    for (const b of broke) expect((b["data"] as { item: string }).item).toBe("flint_steel");
  });

  test("mending a carried item writes a repair entry", async () => {
    const m = genesis(7, Date.parse("2026-03-01T06:30:00Z"));
    m.inventory = invAdd(m.inventory, "stone", 2).map((s) =>
      s.item === "knife" ? { ...s, condition: 0.3 } : s,
    );
    const logs = await runFirst(m, { type: "repair", item: "knife" });
    const rep = logs.filter((e) => e["kind"] === "repair");
    expect(rep).toHaveLength(1);
    expect((rep[0]!["data"] as { item: string }).item).toBe("knife");
  });
});

describe("readMind migrates an old-shape saved state", () => {
  test("adds the expansion layer, keeps old nodes, and is idempotent", () => {
    const fresh = genesis(SEED, BORN);
    const extras = new Set(extraNodesOf(fresh.world).map((n) => n.id));
    expect(extras.size).toBeGreaterThan(0);
    const oldWorld = {
      ...fresh.world,
      nodes: fresh.world.nodes.filter((n) => !extras.has(n.id)),
    };
    delete (oldWorld as { ext?: unknown }).ext;
    const old = JSON.parse(JSON.stringify({ ...fresh, world: oldWorld })) as Record<
      string,
      unknown
    >;
    delete old["memories"];
    delete old["next_memory_id"];
    const m = readMind({ mind: old })!;
    expect(m.world.ext?.layer).toBeGreaterThanOrEqual(1);
    expect(placesOf(m.world).length).toBeGreaterThan(0);
    for (const n of oldWorld.nodes) expect(m.world.nodes.find((x) => x.id === n.id)).toEqual(n);
    for (const id of extras) expect(m.world.nodes.some((x) => x.id === id)).toBe(true);
    expect(m.memories).toEqual([]);
    expect(m.next_memory_id).toBe(1);
    expect(readMind({ mind: m })!.world.nodes).toHaveLength(m.world.nodes.length);
  });
});
