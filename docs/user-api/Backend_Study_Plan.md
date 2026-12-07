# Sultan X backend: module study plan

**Goal:** know every part of the user backend, one module at a time:
- what it does and why it exists (the GDD rule behind it)
- which Unity screen uses it
- how each of its files works
- what it stores in MongoDB

You study in free time, a sitting at a time, and track progress in **[Backend_Study_Tracker.xlsx](Backend_Study_Tracker.xlsx)**.

**How this differs from the BFP:**
- The **BFP** ([Backend_Feature_Plan.xlsx](Backend_Feature_Plan.xlsx)) goes *feature by feature*: P1–P7 and F01–F22 cards, each a flow that crosses modules. P1–P7 and F01 are done; F21 is in progress.
- **This plan** goes *module by module*: the parts the flows are made of.
- Each tracker row names its BFP card, so studying the module also feeds that card.

## 1. The backend at a glance

Scanned from `main @ ea10de2` on 2026-11-25:

| What | Count |
| --- | --- |
| Modules | **86** folders in `backend/src/modules`, plus 9 other areas (app shell, common, env, shared utils, i18n, scoring contract, migrations, e2e tests, scripts) |
| Code | **932** source files, about **136k lines** (119k in modules), plus 329 test files (about 81k lines) |
| Data | **114** MongoDB collections named in the code (109 owned by a module) |
| Ways in | **327** HTTP routes (216 player, 15 public, 96 staff), 18 inbound socket events, 18 crons and intervals, 6 BullMQ workers |

Every module has the same shape (from `CLAUDE.md`), so once you know it you can read any module the same way:

```mermaid
flowchart LR
  U[Unity client] -->|HTTP| G["common: AuthGuard → Throttler → ValidationPipe"]
  A[DriftGameAdmin] -->|"admin routes (@AdminOnly / @AdminRead)"| G
  U <-->|Socket.IO| SK[socket gateway]
  G --> C[controller]
  C --> SV["service (the rules)"]
  SK --> SV
  T["tasks crons · BullMQ workers"] --> SV
  SV --> R[repository] --> M[(MongoDB)]
  SV <--> RD[("Redis: cache · sessions · locks")]
  SV -->|"other modules' exported services"| X["wallet · reward-grant · notif · socket push"]
```

## 2. What you get

| Item | Where | What it is |
| --- | --- | --- |
| **Tracker** | [docs/Backend_Study_Tracker.xlsx](Backend_Study_Tracker.xlsx) | See the sheet list below the table |
| **Module notes** | `docs/system/modules/<module>.md` | One per module. You write it (with AI) when you study that module, from [_TEMPLATE.md](system/modules/_TEMPLATE.md) |
| **This plan** | `docs/Backend_Study_Plan.md` | Order, method, time |

The tracker's sheets:
- **Overview:** your pace, progress and projected finish date.
- **Modules:** 95 rows in study order, each with what / why / Unity screen / GDD / collections / used-by, plus your Status and Actual time.
- **Files:** all 1303 files, to tick as you read.
- **Collections:** 114 collections and what each stores.
- **Entry Points:** every route, socket event, cron and worker, mapped to its module.
- **How to use** and **Change Log.**

## 3. Study order: 11 phases

The rule:
1. First learn what everything else depends on: the request path, the account, config and money.
2. Then follow the player's journey: match → progression → items and store → social → messages.
3. Background jobs come last, because they call into all of the above.

| Phase | Rows | Est. hours | Modules (in order) | BFP cards |
| --- | --- | --- | --- | --- |
| 1 · Foundations | 9 | 11 | **app shell**, **common**, env config, shared utils, i18n, **redis**, clock, localization, queue | P1, P5, P6 |
| 2 · Account & session | 8 | 21 | **auth**, **user**, user-auth-provider, game-setting, settings, **delete-acc-req**, account-purge, **qa-test-account** | P1, F01 |
| 3 · Live-ops config & app gate | 5 | 17 | **config**, **config-admin**, client-config, **app-status**, admin-audit | P2, F18 |
| 4 · Money, rewards & realtime | 4 | 15.5 | **wallet**, **reward-grant**, **game-data-transaction**, socket | P3, P4 |
| 5 · Match setup | 7 | 20 | gamemode, challenge, matchmaking, bot, play-session, **match**, custom-room | F02, F21 |
| 6 · Scoring, anti-cheat & settlement | 9 | 29.5 | **scoring**, contract, **score-config**, telemetry, **anti-cheat**, **match-settle**, replay, match-history, **match-player-data** | F03, F04, F22, F05 |
| 7 · Progression | 17 | 52.5 | playerlevel, **level-progress**, lxp-boost, **season**, player-rank, **rank-config**, **player-rank-state**, rank-progress, **daily-reward**, **mission**, mission-progress, **mission-progress-transactions**, achievement, **achievement-progress**, achievement-progress-trxn, **battle-pass**, leaderboard | F06–F10, F20 |
| 8 · Items, garage & store | 12 | 60 | assetData, gameData, catalog, car, car-config, **player-inventory**, **store**, **iap**, **rename-card**, **plates**, **plate-auction**, **live-events** | F11, F12, F13 |
| 9 · Social | 11 | 26 | friend-req, recent-player, player-block, room-invite, **profile**, crew, crew-config, crew-member, crew-join-request, crew-chat, **crew-season-score** | F14, F15, F19 |
| 10 · Messaging, support & analytics | 9 | 32 | notif, inbox, lobby-popup, analytics, feedback, feedback-question, player-report, **support**, game-open | F16, F17, F20 |
| 11 · Background jobs & tooling | 4 | 8 | **tasks**, **migrations**, e2e tests, scripts | P5 |
| **Total** | **95** | **292.5** | | |

**High-risk rows** (they move currency, items or rank, pay out on a schedule, or gate every request) are marked **High** on the Modules sheet. They get 25% more time, and you should read every branch of them, not just the happy path.

## 4. One module = one sitting

| Step | Time | What you do |
| --- | --- | --- |
| 1 | 5 min | **Modules sheet:** read the row (what, why, Unity screen, collections, used by). Set Status = *In progress*, Started = today. |
| 2 | 5 min | **Ask AI for the module note** with the prompt in section 6. It writes `docs/system/modules/<module>.md`. |
| 3 | 15 min | **Read the note**: its file table, data and flows. |
| 4 | most of it | **Read the code in this order:** `*.module.ts` → `schemas/` → `repositories/` → the *Start reading at* service → controller → `dto/` → types and helpers → one `*.spec.ts`. On the **Files** sheet, filter to the module, tick each file read and write one line in your own words. |
| 5 | 15 min | **See the data:** open each owned collection in Compass on the **local** database and read one real document. Tick *Seen* on the **Collections** sheet. |
| 6 | 15 min | **Trace one flow end to end:** Unity call (Entry Points sheet) → controller → service → repository → collection, and anything it pushes (socket, inbox, wallet). |
| 7 | 10 min | **Answer the six questions** (section 5) without looking. |
| 8 | 2 min | **Close the row:** Status = *Done*, Finished, Actual (h), Confidence 1–5. Put anything wrong or surprising on the BFP **Gaps** sheet. |

How deep to read:
- **High risk:** read every branch, and find the idempotency key, lock or unique index.
- **Low risk:** skim.
- **Skip:** JSON data and fixtures. Read only one or two tests per module; tests show intended behaviour.
- **Rows over 6 hours** (store, notif, config, match-settle, player-inventory and others): split them into one sitting per sub-folder or main flow.

## 5. The six questions (answer them before you mark a row Done)

1. What does it do, and which GDD rule makes it necessary?
2. Who calls it: which Unity screen (route or socket event), which other modules, which cron?
3. What does it store: which collection, what does one document look like, which Redis keys?
4. What does it change outside itself (wallet, inventory, notifications, other collections)?
5. What stops it from acting twice or wrongly (idempotency key, lock, unique index, transaction, validation)?
6. If it broke, what would players notice, and what else would break (see the *Used by* column)?

## 6. Prompt for the AI module note (copy, then fill in the `<…>` parts)

```text
Draft docs/system/modules/<module>.md using docs/system/modules/_TEMPLATE.md.
Read every file in backend/src/modules/<module>/, the module's rows in docs/Backend_Study_Tracker.xlsx
(Modules, Files, Collections, Entry Points), the Unity doc <docs/…-client-changes.md> and the GDD file <GDD path>.
Plain words; flow and data first, code second. One line per file (what it does, key functions).
For each collection: what one document is, key fields, indexes, who writes it and who reads it.
List every entry point and who calls it (Unity screen, DriftGameAdmin, cron, worker).
Mark anything you could not confirm in the code with ⚠ and list where the code and the GDD differ.
Do not change any code. Local database only if you need to look at data.
```

## 7. Time and pace

**How each row's estimate is worked out:**
- Start with 0.5 h fixed.
- Add reading time: logic lines ÷ 600, repository lines ÷ 1,000, and schema / DTO / type lines ÷ 2,000.
- Add 0.25 h per owned collection (at most 4 are counted).
- Multiply by 1.25 if the row is High risk.
- Round up to 0.5 h.

Tooling rows (contract, migrations, e2e tests, scripts) are only skimmed, so they have fixed small estimates. The reading speeds are yellow cells on the Overview sheet: change them and every estimate updates.

**Total: about 290 hours** (292.5 by the formula). The biggest rows are store (17.5 h), notif (12 h), config (10.5 h), match-settle (10 h), player-inventory (10 h), player-rank-state (8.5 h).

| If you study… | You finish in about |
| --- | --- |
| 3 hours a week | about 98 weeks (22 months) |
| 5 hours a week | about 59 weeks (13 months) |
| 8 hours a week | about 37 weeks (8 months) |
| 10 hours a week | about 29 weeks (7 months) |

**If that is too long, use the shortcut:**
1. Do a map-level pass first: for each row, read the tracker row and the AI note and look at the data, but only skim the code. That takes about half the time.
2. Then read in depth only the **High**-risk rows and the modules your current work touches.

**Calibrate after your first 3–5 rows.** The Overview shows your **pace factor** (actual ÷ estimate on the rows you've finished) and uses it to re-project the finish date. If the factor stays far from 1.0, change the lines-per-hour cells so the estimates fit you.

## 8. Rhythm

- **Session 0 (2–3 h, before phase 1):** read the *What / Why / Used in Unity* columns of all 95 rows and the Collections sheet once. You get the whole map before you go deep.
- **Then one row per sitting,** phases in order. When you finish a phase:
  - update its BFP card
  - write one paragraph in your notes on how the phase's modules work together
- **Weekly, 10 minutes:** check the Overview (hours, pace factor, Revisit rows).

## 9. Keeping it true while the code moves

The backend changes most weeks.
- **After a merge, check the rows you've finished:** run `git log --since=<Finished date> --stat -- backend/src/modules/<module>`. If the module changed:
  - set Status = *Revisit*
  - add a line to the note's *Changes since I studied it* table
- **After big merges, refresh the tracker:** ask Claude to "refresh the study tracker". It rescans the code and keeps every yellow cell (status, dates, hours, ticks, notes).

## 10. Rules while studying

- **Local MongoDB and Redis only** (`127.0.0.1`). Check that `.env` points at localhost before you start the server, and never study against cloud dev or prod.
- **Never open the secret files:** `.env`, `ecosystem.config.js`, `firebase-service-account.json`.
- **Stop any server you started**, and leave port 5000 free.
- **Studying changes docs only.** No code changes; bugs you find go to the BFP Gaps sheet as tasks for later.

## 11. Where things are

| What | Where |
| --- | --- |
| Feature plan (BFP) | [docs/Backend_Feature_Plan.xlsx](Backend_Feature_Plan.xlsx) |
| P1 card (request, auth, session) | [docs/system/platform/P1-request-auth-session.md](system/platform/P1-request-auth-session.md) |
| P2 card (remote config) | ⚠ Only on branch `apiOptimization` (commit `ba9ffb3`), not on `main`. Bring it over if you want to keep it. |
| Unity API docs | `docs/*-client-changes.md` (named in each tracker row) |
| GDD | `G:\Shared drives\Bilkesh\Sultan X\GDD`. Start at *Sultan X GDD Master Index.xlsx*. (`CLAUDE.md` still says `D:`.) |
| Module note template | [docs/system/modules/_TEMPLATE.md](system/modules/_TEMPLATE.md) |
