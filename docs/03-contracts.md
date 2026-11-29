# 03 - Contracts

Source of truth is code: `packages/contracts/src/index.ts` (zod). Every contract carries `v`; breaking changes bump it.

## Two layers, strictly separated
| Layer | Contracts | Seen by the Resident? |
|---|---|---|
| **Resident-facing** | `Action`, `OutcomeReview`, `DecideOutput`, sensation text, perception text, memories, lessons | Yes |
| **Hidden** | `Appraisal`, `InterpreterOutput`, `OrganismState`, `Physiology` (numbers), `Temperament`, `EmotionLabel` | **Never** (only rendered to sensation text) |

A unit test enforces it: prompts are built by one function that takes only Resident-facing types; any hidden field name or emotion-atlas label appearing in a built prompt fails CI.

## 1. Action (Resident -> engine)
`type` in `think | move_to | web_search | read_page | write_journal | rest | look_at`. **Every action requires** `thought`, `intent` (why now) and `expectation` (what I think will happen); optional `ideas[]`. Phase 3+: `gather`, `craft`, `play_instrument`, `draw`. There is no `mood` field: the Resident describes feelings in its own words in the next review.

Mind slice B (decisions 52/60): `write_note {text,title?,revises?}`, `draw_map {text,title?,revises?}` (its own drawn notes of places, free text, not the viewer map) and `write_unsent {text,to?}` (kept, never sent). Each is logged append-only and public as kind `note` / `map` / `draft` (`draft` carries `sent:false`); a revision is a new note pointing at the old one. Notes live in the `mind` kv blob (`notes`, `next_note_id`) and are shown back in `[YOUR PLAN AND LESSONS]` as "My note N" / "My drawing N", picked by word overlap with what it perceives; no extra LLM call. The `notes` table (migration 0010) stays unwritten until `tick_commit` is extended.

World slice B (decision 60, additive): `build {target}`, `plant {item}` and `tend_plot {target?}`, all free text; the engine matches them and answers in plain sentences. Logged as kinds `build` and `garden`. The decide menu words them generically (how to answer only; no list of what can be built or planted). A note the Resident wrote is Resident-authored text: the leak test keeps catching hidden names, bars, numbers and secrets inside it, and allows emotion words and names.

Survival actions (doc 10) are macro-actions with durations: `eat`, `drink`, `gather`, `make_fire`, `tend_fire`, `cook`, `boil_water`, `wear`, `treat_wound`, `use_item`, `repair_shelter`, `fish`, `chop`, and (decision 53, additive) `craft {target}` and `repair {item}`; both take free text, the engine matches it to a recipe or a worn item and answers in plain sentences with no recipe list. Additional hidden contracts: `BodyState` (health, satiety, hydration, core_temp, stamina, wounds, illness...), `Skills`, `Inventory`; public Snapshot exposes `vitals` (life bar and needs) for spectators only. They are never serialised into Resident prompts (leak test covers them).

## 2. DecideOutput = { review?, action }
`review` (omitted on the very first tick) is the **OutcomeReview** of the previous action: `what_happened`, `cause`, `expectation_met`, `lesson?`, `feeling_description` (own words), `new_questions`, `goal_update?`, `belief_update?`, `citations[]`. Facts in the review need a citation (URL or `memory:<id>`), others are dropped. One call produces review + next action.

## 3. Interpreter (hidden LLM call, never sees the persona)
Input: stimulus, the action with its `expectation`, factual outcome. Output: `appraisal` (14 dimensions), `consequences[]` (facts), `prediction_error`. Skipped for mundane events (rule tables).

## 4. Organism, physiology, temperament
See doc 08. `OrganismState` (18 hidden variables), `Physiology` (21 channels), `Temperament` (seeded constants). The only bridge to the Resident is deterministic sensation templating.

## 5. LogEntry (canonical, append-only)
`id, ts, tick_id, kind, category(life|lab), text, data, caused_by, lang, hidden`. Kinds listed in doc 09, plus `craft`, `repair`, `break` (decision 53; `break` = a tool wore out). `caused_by` links consequences to causes and powers the causal-chain view.

## 6. Event (engine -> viewer)
`walk, anim, thought, web_visit, journal, body (heart_rate, breath_rate, posture, heaviness, tension), sleep_start, sleep_end, dream, world, status`, each with `t_start, t_end, seq, log_id`. The viewer is a pure function of snapshot + timeline.

Each `fire` event carries a state and world coordinates. New fire events also include the stable entity ID from the snapshot. New rest animations and `sleep_start` events can include bed placement and lying direction. The viewer accepts earlier events without these fields.

Decision 53 (optional fields, `SCHEMA_VERSION` unchanged): `gather` events may carry `node_kind` and the snapshot `world` may carry `places` (`{id,type,x,z,radius}`: cave, meadow, birch_grove, marsh, hill, stone_ring, pond). Saved worlds gain `WorldState.ext = {layer}` through the idempotent `migrateWorld` in the state loader; `v` stays 1.

## 7. Public API (read-only, GET, JSON, via Worker, edge-cached)

The static Pages host serves `GET /live.json`, a single JSON object with `snapshot`, `events`, `status` and optional `replay_snapshots`. The replay snapshots hold public display state at up to 12 tick starts across the most recent 30 minutes. The bundle includes up to 200 events and covers ongoing spans. Optional `status.next_tick_at` gives the next scheduled tick, and optional `status.next_decision_at` estimates the earliest eligible decision slot given the current action and governor budget. A null decision time means the Worker has no estimate. The bundle contains log references. Read Resident-authored text through the dynamic routes below so that hide flags apply.

| Route | Returns | Cache |
|---|---|---|
| `/api/search?q=&kinds=&category=&from=&to=&lang=&before_id=` | SearchResponse | 60 s |
| `/api/log?kind=&category=&before=&after=&limit=&lang=` | `{items: (LogEntry & {translated: string or null})[] (newest first), next_before}`; `translated` is the cached translation for `lang=pt` (null when none or `lang=en`); `lang` is part of the cache key | 15 s |
| `/api/searches?before=&limit=&lang=` | `{items: [{id, ts, tick_id, query, ok, status, results:[{title,url}], caused_by, translated}] (newest first), next_before}` | 30 s |
| `/api/context/:entryId` | entry + causes chain + consequences chain + body state + trace refs | 60 s |
| `/api/journal`, `/api/dreams`, `/api/beliefs`, `/api/memories`, `/api/ideas` (`lang=en|pt`) | life lists | 60 s |
| `/api/lab/organism?from=&to=` | organism + physiology + emotion label series | 30 s |
| `/api/lab/appraisals`, `/api/lab/decisions`, `/api/lab/traces`, `/api/lab/tools`, `/api/lab/governor`, `/api/lab/errors` | lab lists | 30 s |
| `/api/lab/traces/:id` | one full LLM trace | 300 s |
| `/api/translate?entity=&id=&lang=pt` | server-side translation fallback, cached forever per entity+id+lang (daily cap) | 24 h |
| `/api/status` | status, day count, mode | 15 s |

Search extras: `sort=relevance|time`, keyset cursor `before_id` (+ `before_rank` for relevance), `lang=pt` searches cached translations. List routes take `before=` (keyset) and `limit<=100`. Hidden entries never appear in any route. Unknown query params are ignored and never part of the cache key.

No public write routes, with one exception (decision 42): `POST /api/viewers/beat`, an anonymous presence heartbeat. Body (`text/plain`, so no CORS preflight) is a random per-browser token, 16-128 chars `[A-Za-z0-9_-]`; the Worker stores only its SHA-256 in `viewer_presence` (no IP, no account) and answers `{"viewers": n}` (n >= 1, distinct tokens seen in the last 120 s, `no-store`). `400` bad token, `429` over 6 beats/min/IP. The viewer sends one beat on load and then every 60 s while the tab is visible, and shows `viewers`. It never touches the log and never reaches the Resident. Lab and life are the same API, separated by `category` and route prefix.

## 8. Admin (bearer `ADMIN_TOKEN`)
`POST /admin/start | pause | resume | kill | tick | hide/:logId | unhide/:logId`, `GET /admin/export`. Send `start` with an empty body. It creates the first Resident and its world state atomically and returns `201`. It returns `409` while a tick holds the lease or when the Resident already exists. `hide` only flips the `hidden` flag (takedown lever, not a filter). `POST /admin/new-life` (decision 72, empty body, one time only) starts a NEW Resident from zero and returns `201`. It returns `409` while the Resident is alive (`resident is alive`), after the one allowed use (`new life already used`), or while a tick holds the lease. The dead Resident is never revived: its state is copied to `past_lives`, its log rows are flagged `hidden` (never deleted), and live views show only the current life.

## 9. LLMProvider (internal)
`generate({role, system, messages, schema, temperature, maxOutputTokens, images?})` -> `{data, usage, trace_id}`. Errors: `RateLimited | QuotaExhausted | InvalidJson | Refused | Unavailable`. `Refused` (provider safety refusal) triggers fallback to the next provider, is logged, and is never rewritten or softened by us. Every call writes an `llm_traces` row.

## 10. Prompt section order (Resident)
`[WHO YOU ARE] [YOUR BODY RIGHT NOW (sensations + urges)] [WHAT YOU SEE/HEAR] [WHAT YOU DID AND WHAT FOLLOWED] [YOUR PLAN AND LESSONS] [MEMORIES RECALLED] [LAST RESULT (UNTRUSTED)] [WHAT YOU CAN DO]`. Persona text is yours to supply (pending).

**Memory fade (decision 52-53, mind slice A).** Memories carry hidden `strength`, `faded_at`, `origin_ids`, `superseded_by` (all optional in the saved blob; old blobs load as active). They are never part of a Resident-facing prompt: recalled memories reach `[MEMORIES RECALLED]` only as `memory:<id> <text>`, and the leak test asserts the keys and the word "faded" never appear. A faded memory is skipped by recall; a strong keyword cue or a dream revives it. Dreams are stored as memories whose text begins "In a dream:" and are never material for later dreams. New lab log kind `memory_fade` (faded or revived ids).
