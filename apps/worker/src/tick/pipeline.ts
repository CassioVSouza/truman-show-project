// The mind tick (doc 02): lease, governor, load, catch-up, sense, decide (LLM 1), engine, interpret (LLM 2 only
// for meaningful stimuli), organism update, ONE batched commit. No storage access except through Db + LogSink.
import { DecideOutput, type Action } from "@truman/contracts";
import { vitals } from "@truman/body";
import { emotionLabels } from "@truman/organism";
import type { z } from "zod";
import type { Db, TickPayload } from "../db/types";
import {
  applyUsage,
  gate,
  governorConfigFromEnv,
  pickMode,
  type Budget,
  type GovernorConfig,
  type Lease,
  type Mode,
} from "../governor";
import { LLMError, LlmClient, type LlmProvider } from "../llm";
import {
  affectSnapshot,
  makeMemory,
  newlyFaded,
  pickDreamMaterial,
  pruneMemories,
  revisit,
  recallMemories,
  toMemoryRow,
  type MemoryKind,
} from "../memory";
import { addNote, recallNotes } from "../memory/notes";
import { noteWarnEntry } from "../prompts";
import {
  ALL_ACTIONS,
  buildDreamPrompt,
  buildPrompt,
  DREAM_MAX_TOKENS,
  DREAM_TEMPERATURE,
  DreamOutput,
  menuLines,
  type ActionName,
} from "../prompts";
import { stubTools, type Tools } from "../tools";
import { appraise } from "./appraise";
import { executeAction, idleFor, recoverResidentPosition, type ExecOutcome } from "./engine";
import { fireAdvanceEvents } from "./fire-events";
import type { LogRef } from "../log";
import {
  projectReplaySnapshot,
  retainReplaySnapshots,
  type SnapshotPublisher,
  type SnapshotSource,
} from "../snapshot";
import { nextDecisionTime, nextTickTime } from "../snapshot/timing";
import type { TickLog, TickRows } from "./ports";
import { drainAnimalEvents } from "./animals";
import { cognition, habitCtx, habitKey, organismStep, physiologyNow, senseNow } from "./senses";
import { newHabitState, observeAction } from "@truman/organism";
import {
  HISTORY_CAP,
  LESSON_CAP,
  QUESTION_CAP,
  anchorClock,
  genesis,
  isoAt,
  readMind,
  worldTimeAt,
  type HistoryItem,
  type MindState,
} from "./state";

type ActionT = z.infer<typeof Action>;

export interface MindTickDeps {
  db: Db;
  /** The single log writer (apps/worker/src/log), one per tick. */
  log: TickLog;
  /** Typed rows other than log entries (events, decisions, traces, usage...). */
  rows: TickRows;
  providers: LlmProvider[];
  tools?: Tools;
  now?: () => Date;
  /** Nominal cron timestamp, so dispatch jitter doesn't skip a due scheduled decision. */
  scheduledAtMs?: number;
  governor?: GovernorConfig;
  lease?: Lease;
  /** Scrubs secrets from error text before it is stored. */
  scrub?: (s: string) => string;
  publishSnapshot?: SnapshotPublisher;
  onSnapshotError?: (tickId: number, error: unknown) => void;
}

export interface MindTickResult {
  ran: boolean;
  reason: string;
  mode: Mode | "skipped";
  tick_id: number | null;
  /** What happened to the Resident this tick. */
  step: "decided" | "continuing" | "idle" | "degraded" | "dead" | "skipped";
  action: string | null;
  llm_calls: number;
}

/** First-person phrase for what the Resident chose (its own words are carried separately). */
export function describeChoice(a: ActionT): string {
  switch (a.type) {
    case "think":
      return "to think";
    case "move_to":
      return `to walk to ${a.station.replace(/_/g, " ")}`;
    case "look_at":
      return `to look closely at ${a.target}`;
    case "write_journal":
      return "to write in my journal";
    case "write_note":
      return "to write a note";
    case "draw_map":
      return "to draw a map";
    case "write_unsent":
      return "to write something I will not send";
    case "rest":
      return "to rest";
    case "web_search":
      return `to search the terminal for "${a.query}"`;
    case "read_page":
      return `to read ${a.url}`;
    case "eat":
      return `to eat ${a.item}`;
    case "drink":
      return `to drink from ${a.source}`;
    case "gather":
      return `to gather ${a.target}`;
    case "chop":
      return `to cut wood from ${a.target}`;
    case "fish":
      return "to fish";
    case "make_fire":
      return "to make a fire";
    case "tend_fire":
      return "to tend the fire";
    case "boil_water":
      return "to boil water";
    case "cook":
      return `to cook ${a.item}`;
    case "wear":
      return a.remove ? `to take off ${a.item}` : `to put on ${a.item}`;
    case "treat_wound":
      return "to bind my wound";
    case "use_item":
      return `to use ${a.item}`;
    case "repair_shelter":
      return "to mend the cabin";
    case "craft":
      return `to make ${a.target}`;
    case "repair":
      return `to mend ${a.item}`;
    case "build":
      return `to build ${a.target}`;
    case "plant":
      return `to plant ${a.item}`;
    case "tend_plot":
      return "to look after what I planted";
  }
}

const historyLines = (m: MindState, n: number): string[] =>
  m.history
    .slice(-n)
    .map(
      (h) =>
        `I chose ${h.did}. I wanted: ${h.intent} I expected: ${h.expectation} What followed: ${h.outcome}`,
    );

const planLines = (m: MindState): string[] => [
  ...m.goals.map((g) => `A goal of mine: ${g}`),
  ...m.questions.map((q) => `A question I have: ${q}`),
  ...m.lessons.map((l) => `I learned: ${l}`),
  ...m.beliefs.map((b) => `I suspect: ${b}`),
];

const keepCitations = (xs: string[]): string[] =>
  xs.filter((c) => /^https?:\/\/\S+$/i.test(c) || /^memory:\d+$/.test(c));

const pushCap = (xs: string[], x: string | undefined, cap: number): string[] =>
  x && !xs.includes(x) ? [...xs, x].slice(-cap) : xs;

function skippedPayload(started: Date, ended: Date, reason: string, mode: string): TickPayload {
  return {
    tick: {
      started_at: started.toISOString(),
      ended_at: ended.toISOString(),
      mode,
      provider: null,
      ok: true,
      error: reason,
    },
    log_entries: [
      { kind: "system", category: "lab", text: `tick skipped: ${reason}`, data: { mode } },
    ],
  };
}

// Covers the bounded scoped DB read (up to 25 s) and Pages upload (up to 15 s).
const SNAPSHOT_LEASE_REMAINING_MS = 45_000;

async function publishCommittedSnapshot(
  deps: MindTickDeps,
  source: SnapshotSource,
  leaseExpiresAt: number,
  now: () => Date,
): Promise<void> {
  try {
    if (deps.lease && leaseExpiresAt - now().getTime() < SNAPSHOT_LEASE_REMAINING_MS)
      throw new Error("tick lease has insufficient time for snapshot publication");
    await deps.publishSnapshot?.(source);
  } catch (error) {
    // The commit already succeeded. Keep the previous public feed and let the next tick catch up.
    deps.onSnapshotError?.(source.tickId, error);
  }
}

export async function runMindTick(deps: MindTickDeps): Promise<MindTickResult> {
  const now = deps.now ?? (() => new Date());
  const cfg = deps.governor ?? governorConfigFromEnv({});
  const started = now();
  const holder = `tick-${started.getTime()}-${crypto.randomUUID().slice(0, 8)}`;
  if (deps.lease && !(await deps.lease.acquire(holder, started, cfg.leaseTtlMs)))
    return {
      ran: false,
      reason: "lease_held",
      mode: "skipped",
      tick_id: null,
      step: "skipped",
      action: null,
      llm_calls: 0,
    };
  let budgetBefore = null as Budget | null;
  try {
    return await inner(deps, started, now, cfg, (b) => (budgetBefore = b));
  } catch (e) {
    const scrub = deps.scrub ?? ((s: string) => s);
    const msg = scrub(e instanceof Error ? e.message : String(e)).slice(0, 300);
    try {
      const b: Budget | null = budgetBefore;
      await deps.db.commitTick({
        tick: {
          started_at: started.toISOString(),
          ended_at: now().toISOString(),
          mode: "failed",
          provider: null,
          ok: false,
          error: msg,
        },
        log_entries: [{ kind: "error", category: "lab", text: `tick failed: ${msg}`, data: {} }],
        ...(b ? { kv: { budget: applyUsage(b, { ok: false }) } } : {}),
      });
    } catch {
      /* the failure row itself failed: the caller logs the original */
    }
    throw e;
  } finally {
    await deps.lease?.release(holder).catch(() => undefined);
  }
}

async function inner(
  deps: MindTickDeps,
  started: Date,
  now: () => Date,
  cfg: GovernorConfig,
  noteBudget: (b: Budget) => void,
): Promise<MindTickResult> {
  const { db, rows: sink, log } = deps;
  const tools = deps.tools ?? stubTools;
  const state = await db.loadState();
  const phase = typeof state.resident?.["phase"] === "string" ? state.resident["phase"] : "unaware";
  const leaseExpiresAt = started.getTime() + cfg.leaseTtlMs;
  const g = gate(state.kv, state.resident);
  const plan = pickMode(state.kv, started, cfg);
  const nextTickAt = nextTickTime(started.getTime(), deps.scheduledAtMs, cfg.tickMinutes);
  noteBudget(plan.budget);
  if (!g.run || plan.mode === "hibernating") {
    const reason = g.run ? "hibernating" : g.reason;
    const res = await db.commitTick(
      skippedPayload(started, now(), reason, g.run ? "hibernating" : "skipped"),
    );
    if (deps.publishSnapshot && state.resident) {
      const mind = readMind(state.kv);
      if (mind) {
        const status =
          state.resident["status"] === "dead"
            ? "dead"
            : reason === "paused"
              ? "paused"
              : "hibernating";
        await publishCommittedSnapshot(
          deps,
          {
            tickId: res.tick_id,
            started,
            tickMinutes: cfg.tickMinutes,
            mind,
            mode: g.run ? "hibernating" : "skipped",
            status,
            phase,
            lastTickAt: state.resident["last_tick_at"],
            nextTickAt,
            nextDecisionAt: null,
            replaySnapshots: retainReplaySnapshots(
              state.kv["replay_snapshots"],
              projectReplaySnapshot(mind, started, status),
            ),
          },
          leaseExpiresAt,
          now,
        );
      }
    }
    return {
      ran: false,
      reason,
      mode: g.run ? "hibernating" : "skipped",
      tick_id: res.tick_id,
      step: "skipped",
      action: null,
      llm_calls: 0,
    };
  }

  const loaded = readMind(state.kv);
  const prevScale = loaded ? (loaded.clock_scale ?? 1) : cfg.timeScale;
  let mind = anchorClock(
    loaded ?? genesis(Number(state.kv["world_seed"]) || 1, started.getTime(), cfg.timeScale),
    started.getTime(),
    cfg.timeScale,
  );
  const tNow = worldTimeAt(mind, started.getTime());
  const recovered = recoverResidentPosition(mind);
  if (recovered !== mind) {
    log.add({ kind: "system", text: "Recovered a Resident position overlapping a solid object." });
    mind = recovered;
  }
  const decisionAtMs = deps.scheduledAtMs ?? started.getTime();
  const day = started.toISOString().slice(0, 10);
  const client = new LlmClient(deps.providers, {
    exhausted: plan.budget.exhausted,
    maxCalls: Math.max(0, Math.min(6, plan.llmCallsLeft)),
  });
  let step: MindTickResult["step"];
  let actionName: string | null = null;
  const wakeBox: { w: { in_min: number; reason: string } | null } = { w: null };
  const note = (ws: Array<{ in_min: number; reason: string }>) => {
    for (const x of ws)
      if (!wakeBox.w || x.in_min < wakeBox.w.in_min)
        wakeBox.w = { in_min: x.in_min, reason: x.reason };
  };
  let searches = 0;
  let deathEventSent = false; // a death inside a Resident action already emitted its event
  let fetches = 0;

  // ---- 4. body and organism catch-up to now (minute-resolution, includes any running macro-action) ----
  const t0 = mind.world.t;
  if (mind.body.alive && t0 < tNow) {
    const gap = tNow - t0;
    const r = idleFor(mind, gap, plan.mode === "idle");
    for (const event of fireAdvanceEvents(mind, mind.world, r.mind.world.t))
      sink.event({ v: 1, actor: "world", ...event });
    mind = drainAnimalEvents(organismStep(r.mind, r.mind.world.t - t0), log, sink);
    note(r.wake);
  }
  const displayStart = mind;
  const busy = mind.body.alive && mind.world.t > tNow + 1e-6;
  const realSinceDecisionMin =
    mind.last_decision_ms !== undefined
      ? (decisionAtMs - mind.last_decision_ms) / 60000
      : (tNow - mind.last_decision_t) / prevScale;
  const due = realSinceDecisionMin >= plan.decisionIntervalMin - 1e-6;

  const gateWhy = {
    alive: mind.body.alive,
    busy,
    due,
    real_since_decision_min: Math.round(realSinceDecisionMin * 100) / 100,
    allow_decide: plan.allowDecide,
    all_out: client.allOut,
    llm_calls_left: plan.llmCallsLeft,
    providers: deps.providers.length,
  };
  if (
    mind.body.alive &&
    !busy &&
    due &&
    plan.allowDecide &&
    !client.allOut &&
    plan.llmCallsLeft > 0 &&
    deps.providers.length > 0
  ) {
    // ---- 5-9 sense, recall, decide, execute ----
    const senses = senseNow(mind);
    const cog = cognition(mind);
    const available = ALL_ACTIONS.filter(
      (a) => (a !== "web_search" || plan.allowSearch) && (a !== "read_page" || plan.allowFetch),
    );
    const recallQuery = [
      ...senses.perception,
      ...senses.sensations,
      ...mind.questions,
      ...mind.goals,
      mind.history[mind.history.length - 1]?.outcome ?? "",
    ].join(" ");
    const recall = recallMemories(mind.memories, {
      queryText: recallQuery,
      affect: affectSnapshot(mind.organism.state),
      nowT: mind.world.t,
      limit: cog.memoryN,
    });
    const prompt = buildPrompt({
      sensations: senses.sensations,
      handsKnow: senses.handsKnow,
      perception: senses.perception,
      history: historyLines(mind, cog.historyN),
      planAndLessons: [
        ...planLines(mind),
        ...recallNotes(mind.notes ?? [], {
          queryText: recallQuery,
          nowT: mind.world.t,
          limit: Math.max(3, cog.memoryN),
        }).lines,
      ],
      memories: recall.lines,
      lastResult: mind.last_result,
      availableActions: menuLines(available),
    });
    if (mind.noticed?.length) mind = { ...mind, noticed: [] }; // shown once
    let decided: z.infer<typeof DecideOutput> | null = null;
    let failure: string | null = null;
    try {
      const r = await client.generate({
        role: "resident",
        system: prompt.system,
        messages: prompt.messages,
        schema: DecideOutput,
        temperature: cog.temperature,
        maxOutputTokens: cog.maxOutputTokens,
      });
      decided = r.data;
    } catch (e) {
      failure = e instanceof LLMError ? e.message : String(e);
    }

    if (!decided) {
      step = "degraded"; // all providers failed: engine-only tick, status degraded (doc 02)
      log.add({
        kind: "error",
        text: `decide failed, idle tick: ${failure}`,
        data: { degraded: true },
      });
    } else {
      step = "decided";
      const d = decided;
      const action = d.action;
      actionName = action.type;
      const seq = mind.action_seq + 1;
      const scrub = deps.scrub ?? ((s: string) => s);
      if (recall.recalled.length > 0) {
        const revivedIds = recall.recalled
          .filter((m) => mind.memories.find((o) => o.id === m.id)?.faded_at != null)
          .map((m) => m.id);
        mind = { ...mind, memories: recall.updated };
        if (revivedIds.length > 0) {
          log.add({
            kind: "memory_fade",
            text: `revived by a cue: ${revivedIds.join(", ")}`,
            data: { action_seq: seq, memory_ids: revivedIds, revived: true, via: "cue" },
          });
        }
        log.add({
          kind: "memory_recall",
          text: recall.lines.join(" | ").slice(0, 500),
          data: { action_seq: seq, memory_ids: recall.recalled.map((m) => m.id) },
        });
      }
      const encodeMemory = (
        kind: MemoryKind,
        text: string,
        importance: number,
        opts: {
          source_url?: string | null;
          topic?: string | null;
          appraisal?: Record<string, unknown> | null;
          causedBy?: LogRef;
          origin_ids?: number[];
        } = {},
      ) => {
        const mem = makeMemory({
          id: mind.next_memory_id,
          created_t: mind.world.t,
          kind,
          text,
          source_url: opts.source_url,
          importance,
          topic: opts.topic,
          affect: affectSnapshot(mind.organism.state),
          origin_ids: opts.origin_ids,
        });
        if (!mem.text) return;
        // Avoid duplicating identical memory text in working memory (e.g. repeated lessons/reflections)
        if (mind.memories.some((m) => m.kind === mem.kind && m.text === mem.text)) return;
        mind = {
          ...mind,
          next_memory_id: mind.next_memory_id + 1,
          memories: [...mind.memories, mem],
        };
        sink.memory(toMemoryRow(mem, { physiology: physiologyNow(mind) }, opts.appraisal ?? null));
        log.add({
          kind: "memory_write",
          text: mem.text,
          data: { action_seq: seq, memory_id: mem.id, kind: mem.kind, importance: mem.importance },
          causedBy: opts.causedBy,
        });
      };
      log.add({ kind: "sensation", text: senses.sensations.join(" "), data: { action_seq: seq } });
      log.add({ kind: "perception", text: senses.perception.join(" "), data: { action_seq: seq } });

      // outcome review of the PREVIOUS action (omitted on the first tick)
      let reviewRef: LogRef | undefined;
      const pend = mind.pending;
      if (pend) {
        const rev = d.review;
        const rr = log.add({
          kind: "outcome_review",
          text: rev ? `${rev.what_happened} Because: ${rev.cause}` : "(no review given)",
          data: {
            reviews_action_seq: pend.seq,
            review: rev ? { ...rev, citations: keepCitations(rev.citations) } : null,
          },
        });
        reviewRef = rr;
        if (rev) {
          const child = (
            kind: "feeling_description" | "lesson" | "question" | "goal" | "belief",
            text: string,
          ) => log.add({ kind, text, data: { reviews_action_seq: pend.seq }, causedBy: rr });
          const belief = rev.belief_update;
          child("feeling_description", rev.feeling_description);
          if (rev.lesson) {
            child("lesson", rev.lesson);
            encodeMemory("lesson", rev.lesson, 0.75, { topic: "lesson", causedBy: rr });
          }
          for (const q of rev.new_questions) child("question", q);
          if (rev.goal_update) child("goal", rev.goal_update);
          if (belief)
            log.add({
              kind: "belief",
              text: belief.hypothesis,
              data: {
                reviews_action_seq: pend.seq,
                confidence: belief.confidence,
                evidence: belief.evidence,
              },
              causedBy: rr,
            });
          mind = {
            ...mind,
            lessons: pushCap(mind.lessons, rev.lesson, LESSON_CAP),
            questions: rev.new_questions.reduce(
              (qs, q) => pushCap(qs, q, QUESTION_CAP),
              mind.questions,
            ),
            goals: pushCap(mind.goals, rev.goal_update, QUESTION_CAP),
            beliefs: pushCap(mind.beliefs, rev.belief_update?.hypothesis, QUESTION_CAP),
          };
        }
        sink.decision({
          action: pend.action,
          intent: pend.intent,
          expectation: pend.expectation,
          outcome: pend.outcome,
          outcome_review: rev ?? null,
          prediction_error: pend.prediction_error,
        });
      }

      const thoughtRef = log.add({
        kind: "thought",
        text: action.thought,
        data: { action_seq: seq },
        causedBy: reviewRef,
      });
      for (const idea of action.ideas ?? [])
        log.add({ kind: "idea", text: idea, data: { action_seq: seq }, causedBy: thoughtRef });
      const actionRef = log.add({
        kind: "action",
        text: `${describeChoice(action)} (${action.intent})`,
        data: { action_seq: seq, action, intent: action.intent, expectation: action.expectation },
        causedBy: thoughtRef,
      });

      const menu = new Set<string>(available as ActionName[]);
      const habitCtxBefore = habitCtx(mind);
      const ex = await executeAction(mind, action, tools, {
        search: plan.allowSearch,
        fetch: plan.allowFetch,
        menu,
      });
      mind = drainAnimalEvents(ex.mind, log, sink);
      const out = ex.out;
      if (out.ok)
        mind = {
          ...mind,
          habits: observeAction(
            mind.habits ?? newHabitState(),
            habitKey(action),
            habitCtxBefore,
            mind.world.t,
          ),
        };
      note(out.wake);
      if (out.tool) {
        const name = out.tool.name;
        if (name === "web_search") searches++;
        else fetches++;
        sink.toolCall({
          tool: name,
          input: { input: scrub(out.tool.input) },
          status: out.tool.outcome.status ?? (out.tool.outcome.ok ? 200 : 0),
          bytes: out.tool.outcome.bytes,
          ok: out.tool.outcome.ok,
          error: out.tool.outcome.ok
            ? null
            : scrub(out.tool.outcome.error ?? "failed").slice(0, 200),
        });
        sink.toolUsage({ day, tool: name, calls: 1 });
        // Queryable, append-only search/read history (public via /api/searches; hide flag applies).
        log.add({
          kind: "tool_call",
          text: scrub(out.tool.input).slice(0, 500),
          data: {
            action_seq: seq,
            tool: name,
            query: name === "web_search" ? scrub(out.tool.input).slice(0, 500) : undefined,
            url: name === "read_page" ? scrub(out.tool.input).slice(0, 500) : undefined,
            from: action.type === "read_page" && action.from ? action.from : undefined,
            ok: out.tool.outcome.ok,
            status: out.tool.outcome.status ?? null,
            results: (out.tool.outcome.results ?? []).slice(0, 10).map((r) => ({
              title: scrub(r.title).slice(0, 200),
              url: scrub(r.url).slice(0, 500),
            })),
            source_url: out.tool.outcome.source_url ?? null,
          },
          causedBy: actionRef,
        });
      }
      if (
        out.ok &&
        (action.type === "write_note" ||
          action.type === "draw_map" ||
          action.type === "write_unsent")
      ) {
        const kind =
          action.type === "draw_map" ? "map" : action.type === "write_unsent" ? "draft" : "note";
        const added = addNote(mind.notes ?? [], mind.next_note_id ?? 1, mind.world.t, {
          kind,
          text: action.text,
          title: action.type === "write_unsent" ? null : (action.title ?? null),
          to: action.type === "write_unsent" ? (action.to ?? null) : null,
          revises: action.type === "write_unsent" ? null : (action.revises ?? null),
        });
        mind = { ...mind, notes: added.notes, next_note_id: added.next_id };
        // Public, append-only log (hard rule 6). Unsent writing is never sent; it is only written down.
        log.add({
          kind,
          text: action.text,
          data: {
            action_seq: seq,
            note_id: added.note.id,
            title: added.note.title,
            to: added.note.to,
            revises: added.note.revises,
            sent: kind === "draft" ? false : undefined,
          },
          causedBy: actionRef,
        });
        // Decision 64: log-only Lab warning if the note quotes hidden-state words. Never alters the text.
        const warn = noteWarnEntry(added.note);
        if (warn) log.add({ ...warn, causedBy: actionRef });
      }
      if (action.type === "write_journal")
        log.add({
          kind: "journal",
          text: action.text,
          data: { action_seq: seq },
          causedBy: actionRef,
        });
      const outcomeRef = log.add({
        kind: "perception",
        text: out.text,
        data: {
          action_seq: seq,
          ok: out.ok,
          minutes: out.minutes,
          facts: out.facts,
          interrupted: out.interrupted,
        },
        causedBy: actionRef,
      });

      if (out.ok && (out.facts.work === "craft" || out.facts.work === "repair") && out.facts.item)
        log.add({
          kind: out.facts.work,
          text: out.text,
          data: { action_seq: seq, item: out.facts.item, qty: out.facts.qty ?? null },
          causedBy: outcomeRef,
        });
      if (out.ok && out.facts.work === "build" && out.facts.item)
        log.add({
          kind: "build",
          text: out.text,
          data: { action_seq: seq, item: out.facts.item, structure: out.facts.structure ?? null },
          causedBy: outcomeRef,
        });
      if (out.ok && out.facts.work === "garden")
        log.add({
          kind: "garden",
          text: out.text,
          data: {
            action_seq: seq,
            plot: out.facts.plot ?? null,
            item: out.facts.item ?? null,
            qty: out.facts.gathered ?? null,
          },
          causedBy: outcomeRef,
        });
      if (typeof out.facts.broke === "string")
        log.add({
          kind: "break",
          text: `${out.facts.broke} wore out and came apart.`,
          data: { action_seq: seq, item: out.facts.broke },
          causedBy: outcomeRef,
        });

      mind = organismStep(mind, out.minutes);
      const ap = await appraise(
        mind,
        out,
        { action: describeChoice(action), intent: action.intent, expectation: action.expectation },
        plan.allowInterpreter && !client.allOut ? client : null,
      );
      mind = ap.mind;
      log.add({
        kind: "appraisal",
        text: `appraisal via ${ap.source}${ap.note ? ` (${ap.note})` : ""}`,
        data: {
          action_seq: seq,
          consequences: ap.consequences,
          prediction_error: ap.prediction_error,
        },
        causedBy: outcomeRef,
      });
      sink.appraisal({ stimulus_ref: outcomeRef, dims: ap.appraisal, source: ap.source });

      // ---- dream synthesis (doc 02/08): after real sleep, one short call that recombines recent memories ----
      // Only in modes that still allow the Interpreter (not thrifty/idle) and only with allowance left for it.
      if (
        out.facts["slept"] === true &&
        out.ok &&
        plan.allowInterpreter &&
        !client.allOut &&
        client.calls < plan.llmCallsLeft &&
        mind.memories.length > 0
      ) {
        // 2-3 recent memories mixed with 1-2 older or faded ones (decision 52); the same single call.
        const mat = pickDreamMaterial(mind.memories, mind.world.t);
        const picked = [...mat.recent, ...mat.old];
        const wasFaded = mat.old.filter((m) => m.faded_at != null).map((m) => m.id);
        // interleave so the older ones do not sit in a separate block
        const lines: string[] = [];
        for (let k = 0; k < Math.max(mat.recent.length, mat.old.length); k++) {
          if (mat.recent[k]) lines.push(mat.recent[k]!.text);
          if (mat.old[k]) lines.push(mat.old[k]!.text);
        }
        try {
          const dp = buildDreamPrompt({ memories: lines });
          const dr = await client.generate({
            role: "dream",
            system: dp.system,
            messages: dp.messages,
            schema: DreamOutput,
            temperature: DREAM_TEMPERATURE,
            maxOutputTokens: DREAM_MAX_TOKENS,
          });
          const dreamRef = log.add({
            kind: "dream",
            text: dr.data.dream,
            data: { action_seq: seq, source_memory_ids: picked.map((m) => m.id) },
            causedBy: outcomeRef,
          });
          // dreaming an older or faded memory is a revisit (bumps it, revives a faded one); recent ones are untouched
          const oldIds = new Set(mat.old.map((m) => m.id));
          mind = {
            ...mind,
            memories: mind.memories.map((m) => (oldIds.has(m.id) ? revisit(m, mind.world.t) : m)),
          };
          if (wasFaded.length > 0) {
            log.add({
              kind: "memory_fade",
              text: `revived by dreaming: ${wasFaded.join(", ")}`,
              data: { action_seq: seq, memory_ids: wasFaded, revived: true, via: "dream" },
              causedBy: dreamRef,
            });
          }
          // told as a dream in prose, so it is never read back as something that happened
          encodeMemory("dream", `In a dream: ${dr.data.dream}`, 0.5, {
            topic: "dream",
            causedBy: dreamRef,
            origin_ids: picked.map((m) => m.id),
          });
        } catch (e) {
          // a failed dream costs nothing but the call; the sleep itself is unaffected
          log.add({
            kind: "error",
            text: `dream failed: ${scrub(e instanceof LLMError ? e.message : String(e)).slice(0, 200)}`,
            data: { dream: true },
          });
        }
      }

      // ---- memory encoding (Resident's own words + state at encoding; never raw untrusted web text) ----
      if (
        action.type === "write_journal" ||
        (out.ok &&
          (action.type === "write_note" ||
            action.type === "draw_map" ||
            action.type === "write_unsent"))
      ) {
        encodeMemory("reflection", action.text, 0.65, {
          topic: action.type === "write_journal" ? "journal" : action.type.replace("write_", ""),
          appraisal: ap.appraisal as unknown as Record<string, unknown>,
          causedBy: outcomeRef,
        });
      } else if (out.tool && out.tool.outcome.ok) {
        const summary =
          action.type === "web_search"
            ? `I searched for "${action.query}". ${action.intent}`
            : action.type === "read_page" && action.from
              ? `I read further into a page. ${action.intent}`
              : `I read a page. ${action.intent}`;
        encodeMemory("discovery", summary, Math.min(0.95, 0.65 + 0.3 * ap.appraisal.novelty), {
          source_url:
            out.tool.outcome.source_url ?? (action.type === "read_page" ? action.url : null),
          topic: action.type === "web_search" ? action.query.slice(0, 80) : "reading",
          appraisal: ap.appraisal as unknown as Record<string, unknown>,
          causedBy: outcomeRef,
        });
      } else if (
        ap.prediction_error >= 0.45 ||
        Math.abs(mind.organism.state.valence) >= 0.45 ||
        out.reflex.length > 0
      ) {
        encodeMemory(
          "experience",
          `I chose ${describeChoice(action)}. ${out.text}`,
          Math.min(
            0.95,
            0.5 + 0.35 * ap.prediction_error + 0.15 * Math.abs(mind.organism.state.valence),
          ),
          {
            topic: action.type,
            appraisal: ap.appraisal as unknown as Record<string, unknown>,
            causedBy: outcomeRef,
          },
        );
      }
      {
        const before = mind.memories;
        mind = { ...mind, memories: pruneMemories(before, mind.world.t) };
        const gone = newlyFaded(before, mind.memories);
        if (gone.length > 0) {
          log.add({
            kind: "memory_fade",
            text: `faded: ${gone.join(", ")}`,
            data: { action_seq: seq, memory_ids: gone, revived: false },
          });
        }
      }

      const item: HistoryItem = {
        seq,
        type: action.type,
        did: `${describeChoice(action)} (${action.thought})`,
        intent: action.intent,
        expectation: action.expectation,
        outcome: out.text,
        ok: out.ok,
      };
      mind = {
        ...mind,
        action_seq: seq,
        history: [...mind.history, item].slice(-HISTORY_CAP),
        pending: {
          seq,
          action: action as unknown as Record<string, unknown>,
          intent: action.intent,
          expectation: action.expectation,
          outcome: { text: out.text, ok: out.ok, facts: out.facts, minutes: out.minutes },
          prediction_error: ap.prediction_error,
        },
        prev_key: out.key,
        last_decision_t: tNow,
        last_decision_ms: decisionAtMs,
      };
      for (const v of out.viewer) {
        if (v.kind === "death") deathEventSent = true;
        sink.event({
          v: 1,
          actor: "resident",
          ...v,
          log_ref: v.kind === "thought" ? thoughtRef : actionRef,
        });
      }
    }
  } else if (!mind.body.alive) {
    step = "dead";
  } else if (busy) {
    step = "continuing";
  } else {
    step = plan.mode === "idle" ? "idle" : "continuing";
  }

  // ---- death is permanent: one causal report, one status flip ----
  const justDied = !mind.body.alive && state.resident?.["status"] !== "dead";
  if (justDied) {
    step = "dead";
    const pend = mind.pending;
    if (pend) {
      sink.decision({
        action: pend.action,
        intent: pend.intent,
        expectation: pend.expectation,
        outcome: pend.outcome,
        outcome_review: null,
        prediction_error: pend.prediction_error,
      });
      mind = { ...mind, pending: null };
    }
    const rep = mind.body.death_report;
    const deathRef = log.add({
      kind: "system",
      text: `Death: ${mind.body.cause_of_death ?? "unknown"}`,
      data: { report: rep ?? null },
    });
    if (!deathEventSent)
      sink.event({
        v: 1,
        actor: "world",
        log_ref: deathRef,
        kind: "death",
        t_start: isoAt(mind, mind.world.t),
        t_end: isoAt(mind, mind.world.t),
        data: { cause: mind.body.cause_of_death ?? "unknown" },
      });
  }

  // ---- 12-13 Lab sample, traces, usage, ONE commit ----
  const physiology = physiologyNow(mind);
  mind = { ...mind, physiology };
  sink.organismSample({
    organism: mind.organism.state,
    physiology,
    emotion_top3: emotionLabels(mind.organism.state, 3),
  });
  for (const t of client.traces) {
    sink.llmTrace(t);
    log.add({
      kind: "llm_trace",
      text: `${t.role} via ${t.provider}: ${t.ok ? "ok" : (t.finish_reason ?? "failed")} (${t.tokens_in}/${t.tokens_out} tokens, ${t.latency_ms} ms)`,
      data: { provider: t.provider, model: t.model, ok: t.ok },
    });
  }
  for (const r of client.refusals)
    log.add({
      kind: "error",
      text: `refusal from ${r.provider}: ${r.reason}`,
      data: { refusal: true },
    });
  for (const [provider, u] of client.usage) sink.usage({ day, provider, ...u });
  const mode: Mode = plan.mode;
  log.add({
    kind: "governor",
    text: `mode ${mode}; step ${step}`,
    data: { mode, step, pressure: plan.pressure, llm_calls: client.calls, gate: gateWhy },
  });

  const budget = applyUsage(plan.budget, {
    llm_calls: client.calls,
    search_calls: searches,
    fetch_calls: fetches,
    ok: true,
    exhausted: client.exhausted,
  });
  const lastProvider = client.traces.length
    ? (client.traces[client.traces.length - 1] as { provider: string }).provider
    : null;
  const dead = !mind.body.alive;
  const status = dead ? "dead" : step === "degraded" || step === "idle" ? "degraded" : "running";
  const replay = deps.publishSnapshot
    ? retainReplaySnapshots(
        state.kv["replay_snapshots"],
        projectReplaySnapshot(
          displayStart,
          started,
          dead && displayStart.body.alive ? "running" : status,
        ),
      )
    : undefined;
  const payload: TickPayload = {
    tick: {
      started_at: started.toISOString(),
      ended_at: now().toISOString(),
      mode,
      provider: lastProvider,
      ok: true,
      error: step === "degraded" ? "providers_failed" : null,
    },
    ...sink.drain(),
    kv: {
      mind,
      budget,
      ...(wakeBox.w ? { wake_request: wakeBox.w } : {}),
      ...(replay ? { replay_snapshots: replay } : {}),
    },
    resident: {
      x: mind.pos.x,
      z: mind.pos.z,
      heading: mind.pos.heading,
      station: mind.station,
      status,
      organism: mind.organism.state,
      physiology,
      vitals: vitals(mind.body),
      skills: mind.skills,
      active_plan: { goals: mind.goals, questions: mind.questions },
      last_tick_at: started.toISOString(),
    },
  };
  log.attach(payload);
  const res = await db.commitTick(payload);
  if (deps.publishSnapshot)
    await publishCommittedSnapshot(
      deps,
      {
        tickId: res.tick_id,
        started,
        tickMinutes: cfg.tickMinutes,
        mind: dead ? mind : displayStart,
        mode,
        status,
        phase,
        lastTickAt: started.toISOString(),
        nextTickAt,
        nextDecisionAt: nextDecisionTime(nextTickAt, mind, budget, cfg, deps.providers),
        replaySnapshots: replay,
      },
      leaseExpiresAt,
      now,
    );
  return {
    ran: true,
    reason: step,
    mode,
    tick_id: res.tick_id,
    step,
    action: actionName,
    llm_calls: client.calls,
  };
}

export type { ExecOutcome };
