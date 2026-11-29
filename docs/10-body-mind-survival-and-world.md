# 10 - Body, Mind, Survival and the Living World

The Resident is simulated as an organism in an environment. **Bars, rates and thresholds live in the engine and are visible to spectators (HUD + Lab). The Resident only receives sensations and urges derived from them (doc 08), plus truthful consequences.** All numbers below are config defaults to tune while watching, not fixed truths.

## 1. Body systems (engine truth)
| System | State | Dynamics |
|---|---|---|
| **Health ("life bar")** 0-100 | `health` | Regenerates slowly (+~1/h) when needs are met and no illness; drained by starvation, dehydration, hypothermia/hyperthermia, injuries, infection, poison. 0 = death |
| **Nutrition** | `satiety` (stomach, drains ~2/h), `energy_reserve` (long-term, drains only when satiety is empty), `nutrient_balance` (variety matters slowly) | Eating food adds satiety/reserve by item; spoiled/toxic food adds illness risk |
| **Hydration** | `hydration` (drains ~4/h, faster when hot/active) | Water sources: spring (clean), river (carries illness risk unless boiled), rain, jar |
| **Thermoregulation** | `core_temp` (37 C), `skin_temp`, `wetness` | Ambient (season, time of day, weather, wind) + insulation (clothing, blanket, shelter, fire) + activity heat + wetness. <35 C hypothermia damage; >39 C heatstroke. Shivering, sweating are physiology channels |
| **Energy / stamina** | `stamina`, `sleep_pressure`, `circadian_phase` | Activity drains stamina; sleep pressure builds ~while awake, drops in sleep; very low stamina or extreme sleep pressure forces micro-sleep (reflex) |
| **Injury** | list of wounds: type (cut, bruise, burn, sprain), location, severity, infected? | Heals with time and care; untreated cuts can infect; sprains slow movement |
| **Illness / immune** | `immune`, active conditions (food poisoning, fever, cold, infection) | Triggered by contaminated water, bad food, cold exposure, wounds; resolved by rest, fluids, warmth, herbs/treatment, immune strength |
| **Pain** | derived from injuries and illness | Narrows attention, raises stress, changes sensations |
| **Senses** | vision range by light, hearing range by noise/weather | Night and fog reduce what perception returns |
| **Hygiene (optional later)** | dirt, wound cleanliness | Raises infection risk |

Derived death causes: `starvation`, `dehydration`, `exposure`, `injury`, `illness`, `poisoning` (logged with a full causal chain).

## 2. Mind systems (engine truth + real effects on prompts)
| System | Effect |
|---|---|
| Attention | Arousal/pain/stress narrow it: perception returns fewer details (tunnel vision), fatigue blurs distant items |
| Working memory | Number of recalled memories and history tuples in the prompt scales down with mental fatigue and sleep deprivation |
| Long-term memory | Forgetting curve: recall probability decays with age, boosted by importance, emotion, rehearsal; consolidation during sleep |
| Learning | Skill levels rise with practice (diminishing returns); lessons stored; habituation lowers repeated responses |
| Motivation | Drives compete by strength (hunger, thirst, cold, fatigue, curiosity, social, expression). Strongest unmet urges dominate the sensation text; no explicit priority list is given |
| Emotion and mood | Appraisal -> organism state -> physiology (doc 08); mood is slow-moving average of core affect |
| Stress and coping | Stress load rises with threat/pain/deprivation; controllability and past success lower it |
| Cognitive fatigue | Noisier, shorter, more impulsive decisions: LLM `temperature` rises, `maxOutputTokens` and recalled context shrink |
| Sleep deprivation | Perception noise, irritability, micro-sleeps, impaired recall |
| Self-model | Plan chain, lessons, beliefs, own feeling descriptions (doc 08) |
| Metacognition | Outcome review each tick (cause, expectation, lesson) |

## 3. Survival skills at birth
Skills are competence levels (0-100) hidden from the Resident as numbers; it learns its own competence from outcomes, memory and short qualitative skill hints (`your hands are practiced / clumsy at...`).

| Skill | Start | Effect |
|---|---|---|
| Drinking & water safety (boil) | 30 | knows to drink; knows boiling cleans water but must still do it |
| Foraging (common safe plants/berries) | 25 | success and correct identification; toxic look-alikes exist, skill lowers poison risk |
| Fire-making | 25 | success chance from flint+steel with dry tinder, lower in rain/wet |
| Fire tending | 25 | keep fire alive, warmth yield |
| Basic shelter / warmth | 20 | blanket, layers, cabin upkeep |
| First aid | 20 | clean/bandage wounds, rest |
| Cooking | 15 | safety and nutrition from food |
| Woodcutting (hand tools) | 10 | gather firewood |
| Fishing | 0 | needs learning and tools |
| Crafting | 0 | phase 3 |
These are capability, not story or goals: the Resident still chooses what to do. A short list of **innate know-how** (procedural, no narrative) is provided in the prompt as `[WHAT YOUR HANDS KNOW]` (how to drink, eat, light a fire, rest, bind a wound). Everything else is discovered through the web, trial and memory.

## 4. The world gives resources (natural, no rescue scripts)
**Starter kit in and around the cabin** (finite, visible, discoverable by looking): water jar (full), ~6 portions of dried food, a few fruits, firewood stack (several fires' worth), flint-and-steel, tinder, knife, cooking pot, wool blanket, simple clothing worn, bed, first-aid scraps (cloth).
**Renewable resources in the map:** spring (clean water), river (illness risk), berry bushes (safe + toxic look-alike), fruit trees (seasonal), edible roots and herbs (some medicinal), mushrooms (edible/toxic), fish (needs skill and a tool), trees (wood), stones, flint, clay, reeds, small animals (phase 3).
**Expansion layer 1 (decision 53).** `generateExtras(seed, layer)` adds, with its own sub-RNG and without changing the base map (golden-hash tested), a meadow, birch grove, marsh, rock overhang (real cover), hill, ring of standing stones and a second pond (risky water), with new gatherables (fibre, birch bark, resin, nuts, honey, eggs, old bones) on the same capacity/regrowth/yield rules. Everything is in `packages/world/src/expansion.ts` (rates, counts, recipes). Saved worlds are migrated on load, once.
**Wear and repair:** tools (knife, flint and steel, pot, fishing line, stone axe, digging stick) lose condition per use and come apart at zero with a plain line (log kind `break`); `repair` mends one with a named raw material. Tools only speed things up in proportion to their condition.
**Crafting:** about eleven recipes in a config table, found by naming the thing (free text, no recipe list, generic failure sentences). Crafting gives `crafting` skill practice. Animals (slice C, decisions 66-71, deployed): hare, grouse, songbird, crow, duck, frog and rare winter wolves are a pure function of seed, hour block, ground cell, season, time of day, habitat and cover (no per-animal state; catch-up equals stepping). They appear as plain perception sentences. `gather` on an animal word becomes a `hunt` action (skill `hunting`, optional knife; yields raw meat and wolf pelts; repeated kills thin the local density). Wolves hurt only through hunting or the ambient `animalHazard` (bite time chosen once per hour block and species; reduced indoors, by shelter and by a burning fire; wounds go through the normal injury path). Rates live in `packages/world/src/animalDefs.ts`. Hidden habits (`packages/organism/src/habits.ts`) form from repeated action in similar context, live in the saved mind state, and reach the Resident only as one vague body-pull sentence. Deeper reading: `read_page` takes `from` and lists up to 20 links, all through the same fetch guard.

**Building and gardening (slice B, decision 60).** `packages/world/src/building.ts` holds the rates and objects; `buildingState.ts` wears structures and grows plots at hour boundaries (catch-up equals stepping); `buildingActions.ts` has `build`, `plant`, `tend_plot` and harvest (reached through `gather` aimed at the garden). Structures (lean-to, windbreak, cairn) persist in `WorldState.structures`, give real shelter scaled by integrity, wear with wind and rain, floor at a kept ruin and can be mended with `repair`. Plots (`WorldState.plots`) grow by rate with season, rain and care, lose health to frost and neglect, and wither unless tended; perennials regrow after harvest. Discovered by trying: free-text targets, generic failure sentences, no caps. Saved worlds get empty `structures` and `plots` on first load (`migrateWorld`, idempotent).
**Economy model:** each node has capacity, regrowth (logistic with season modulation), yield per gather by skill/tool, depletion and recovery time. Weather (rain, drought, snow) and season change regrowth and temperature. **Gentle start:** a configurable abundance multiplier (default 1.5x) fades linearly to 1.0 over the first 14 days so a first inexperienced week is survivable but not guaranteed. After that, the world is plain and consistent.
Seasons: configurable length (`SEASON_DAYS`, default 14 real days per season) so changes are watchable. Day/night follows real time.

## 5. Autonomic reflexes (engine, no LLM)
Scheduled ticks are three real minutes apart. Reflexes act between decisions and are deterministic and logged: withdraw a hand from fire, shiver, sweat, flinch, vomit after toxin, micro-sleep at exhaustion, faint at very low health, and stumble when exhausted. Eating, fire and shelter remain the Resident's decisions.
**Early wake:** crossing a critical threshold (sudden injury, severe hypothermia onset, health < 25, fire out in cold, etc.) schedules an extra tick within ~1-2 minutes, if the governor allows. Otherwise the engine continues the current macro-action safely.

## 6. Actions (macro-actions with durations)
One decision covers a duration (e.g. forage 30 min, rest 4 h). While it runs, the engine advances the body each minute. New actions: `eat(item)`, `drink(source)`, `gather(target)`, `make_fire`, `tend_fire`, `cook(item)`, `boil_water`, `wear/remove(item)`, `treat_wound`, `sleep/rest`, `use_item`, `build/repair_shelter`, `fish`, `chop`. `craft(target)` and `repair(item)` (decision 53). Phase 3 adds `play_instrument`, `draw`.

Movement uses deterministic routes around solid obstacles. Actions that require approaching resources or water stop within reach, and the viewer animates the approach from the recorded route.
The cabin walls have a passable doorway. Rest uses the conditions at the actual site, including shelter and weather. An outdoor fire needs nearby ground clear of solid objects and water. Indoors the fire uses the hearth.

## 7. Death
Health reaching 0 ends that life: a causal death report is logged (what led to it, body timeline), the Resident is marked `dead`, the world freezes and the viewer switches to memorial/replay. Default design: **no respawn**, no scripted rescue. Decision 72: exactly one new, separate life may begin after the first death, from zero (no memory or world carry-over); further lives need a new owner decision.

## 8. Starting tuning (all config; expect changes)
starting hydration 65 (satiety 70, reserve 60, stamina 90), satiety -2/h, hydration -4/h (x1.5 hot), stamina -3.5/h awake, sleep restores +12/h, health regen +1/h (needs met), starvation -2 health/h after reserves empty, dehydration -4 health/h at 0, hypothermia -3/h below 35 C, river water illness chance 35% without boiling (lower with immunity/skill), toxic look-alike berry ~20% of unidentified. **Decision 73: `recoveryScale` = 4** (body config) multiplies every recovery rate only: food/water gains per eat/drink action (the item quantity consumed is unchanged), stamina rest and sleep restore, sleep-pressure drop, health regen, wound healing, illness recovery, and rewarming of a chilled core (warm time constant / 4; heating above normal and all drains unchanged). Numbers above are base rates before this scale. With it, idle still dies about day 2 and competent survives, but a random policy usually survives 14 days (it died around day 4-6 at scale 1); the scale-1 calibration is kept as a test. Validate with a simulated 14-day run (Phase 1 test) that a competent policy survives and an idle policy dies by dehydration around day 2. A random policy dies around day 4-6 only at `recoveryScale` 1 (kept as a test); at the default scale 4 it usually survives (42/42 in the decision 73 run).
