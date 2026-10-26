# MF5 Reward config: achievements, rank RC + season trail, mission RC — client and admin changes

Backend branch `gdd-build`. Config + grant services only: the triggers (match settle, promotion, mission progress, SR1 timestamps) stay with G01/G06 (paused) and call the services below when they un-pause.

Rules (GDD accepted 2026-10-24; Admin canvas v26 hand-off `Handoff_Admin_SR1_2026-10-24`): Achievements R1–R6 + sheets Achievements/Titles; Rank Rewards R1–R5 + sheet Rewards; Leaderboards R29 (rank rewards are the competitive track); Mission Machine R5–R10, R14 + sheet RC Rewards; hand-off `Handoff_Reward_Assets_2026-10-24` §1, §2, §5. Admin boards: ADM-42 Economy, ADM-43 Rank, ADM-41 Seasons (trail IDs), ADM-46 Achievements (Admin canvas, not in the registry yet), ADM-48 Mission boards (registry row added 2026-10-24).

## 1. Config keys (T35)

### `economy` (editors ADMIN + DESIGN), 3 fields added

| Field | Default | Rule |
|---|---|---|
| `ach_tier_rc` | 100 | RC with every achievement tier (Achievements R2). |
| `rank_promotion_rc` | 200 | RC on every full-rank promotion, every season, re-climbs after the soft reset included (Rank Rewards R3). |
| `mission_rc_table` | `{ daily: { easy: 15, medium: 20, hard: 35 }, weekly: { easy: 35, medium: 55, hard: 80 } }` | Mission RC by cadence and difficulty (Mission Machine › RC Rewards). 2,640 RC per pass with the GDD boards. |

Whole RC, 0–100,000 (strict). All three are milestone/mission RC, so the Prosperity Index applies at grant time (`floor(base × index)`). A version stored before MF5 reads with these defaults filled; migration `20261024055204-mf5RewardConfig` writes them as a new active version.

### `ach_defs` (editors ADMIN + DESIGN, no approval), new

`{ counting_scope, achievements[] }`:
- `achievements[]`: `{ id: ACH-###, task_key, mode: drift_duel|elimination|drift_club, thresholds: [5 rising ints], titles: [5 × TTL-###] }`. Defaults = the GDD (ACH-002 2/3/5/7/10, ACH-003 1/4/10/30/80, ACH-004 1/5/15/60/150, ACH-001/005/006/007 as in the sheet; titles TTL-014…048). Ids, task keys and titles are unique across the key.
- `counting_scope` (fixed literals, for G01): `{ rooms: "auto_rooms", drift_club_public_rooms: true, custom_rooms: false, modes: ["drift_duel","elimination","drift_club"] }` — Auto Rooms only; Drift Club public rooms count; Custom Rooms (private Drift Club rooms included) never count.
- ADM-46: thresholds editable; titles and counting rules change only in the GDD (shown read-only).

### `season_trails` (editors ADMIN + LIVE_OPS, no approval), new

`{ seasons: [{ season_id, trails: { saqr, fursan, ameer, malik, sultan_x } }] }` (TRL-###). Default `{ seasons: [] }` (Rank Rewards Open Item 1: Smit · Live Ops assign the IDs per season).
- Every trail id once in the whole key (a season trail is never re-issued); one entry per season; all five tints required (Salik gets none).
- 400 `SEASON_TRAIL_LOCKED`: changing or removing a season whose season-end grant has started.
- 400 `SEASON_TRAIL_NOT_RANK_ONLY`: a trail id that is also a Daily Reward Day 3/7 item (rank rewards only, R2).

### `mission_boards` (editors ADMIN + DESIGN; LEAD approval for a live pass), new

`{ passes: [{ pass_id: "BP#", name, month: "YYYY-MM", missions: [{ id, type: daily|weekly, index, task_type: SR1…SR6, mode, match_type, target, text: { en, ar|null }, difficulty: easy|medium|hard, bpxp }] }] }`. Defaults = the GDD boards: BP1 Desert Crown (2027-01) and BP2 Night Falcon (2027-02), 56 daily + 24 weekly missions each, 6,500 BPXP each. `index` = the week (weekly) or day (daily) of the season.
- Validation: 56 daily + 24 weekly per pass; unique ids; R5 (SR5 Duel/Elimination), R6 (SR6 Duel only), daily SR6 target ≤ 3, R8 (weekly difficulty by task), R9 (daily difficulty by day), R10 (two daily slots never share a task type), R13 (BPXP rises with difficulty within a week and never falls week to week), ≥ 5,000 BPXP per pass (tier 50).
- RC is not stored: the Economy table value by cadence and difficulty.
- `approval`: a change to a pass whose month has started (live or past, Riyadh) needs LEAD (or ADMIN) approval (ADM-48 "Bilkesh approves a live pass").
- ADM-48 edits BPXP only; tasks, targets and texts are the GDD board.

## 2. Grant services (`src/modules/reward-grant`)

Every payout writes one `reward_grants` row under a unique `grantKey`; the RC goes through `WalletService.grant` with the same key, and the item through inventory with the row id as the audit id, so a retry or a parallel call pays once.

| Service | Pays | Once per (`grantKey`) | Ledger source |
|---|---|---|---|
| `AchievementRewardService.grantTier(user, achId, tier)` / `grantForTotal(user, achId, lifetimeTotal)` | tier title + `ach_tier_rc` | `ach_tier:<user>:<ACH>:<tier>` | `milestone` |
| `RankRewardService.onFullRankPromotion(user, seasonId, toRank)` | `rank_promotion_rc` + the rank-up item | RC `rank_promo:<user>:<season>:<rank>`, item `rank_item:<user>:<rank>` (no season: first promotion ever) | `milestone` |
| `RankRewardService.grantSeasonTrail(user, season, peakRank)` | that season's trail in the tint of the highest rank | `season_trail:<user>:<season>` | — |
| `MissionRewardService.grantBoardMission(user, { passId, missionId, windowKey })` / `grantMissionRc(user, { seasonId, missionId, type, difficulty, windowKey })` | `mission_rc_table` value | `mission_rc:<user>:<pass or season>:<mission>:<window>` | `mission` |

- Rank-up items (GDD ids): Saqr NFR-013 · Fursan PDC-010 · Ameer STP-007 · Malik PFR-017 · Sultan X TTL-013. Titles with their own animated frame: TTL-013 and the Royal tiers TTL-018/023/028/033/038/043/048 (`ANIMATED_FRAME_TITLE`); Bronze–Platinum use the shared plates bronze/silver/gold/amethyst.
- Item resolution: catalog row by `metaData.itemCode`; else the legacy catalog reward (achievement tier / player-rank row) so the shipped client keeps working; else `item.status = pending_catalog` for the M15 backfill (`reward_grants` index `item.status + item.itemCode`). An item the player already owns is `already_owned` (RC still paid).
- Analytics: EV-023 `achievement_unlock` `{ ach_id, tier, title_id }` and EV-010 `mission_event` `{ action: "completed", mission_id, cadence, difficulty: e|m|h, rc }`, once per new grant.

### Legacy rank path (match settle, live today)

`RankProgressionService.grantAndAudit` now grants the rank-up item through `RankRewardService.grantRankUpItem`: **first promotion ever only** (a re-climb in a later season gets no second item). It pays no promotion RC (that trigger is G01). `rankPopUp` / `grantedRewardRanks` fire only when the item was granted (or recorded for the backfill) by that match.

### Season-end Drift Trail job

`SeasonTrailService.runSeasonEnd(seasonId)` + cron `SeasonTrailTaskService` (00:10 Asia/Riyadh daily): for every `season_calendar` season that has ended without a finished run, grants each Captain whose `peakRankThisSeason` (that season's rank-state row) is Saqr or above. One `reward_season_runs` row per season (`running` → `done`, counts); a Redis lock keeps instances from running it twice. A season without `season_trails` IDs logs `SEASON_TRAIL_IDS_MISSING` and is retried the next day. It reads the ended season's rows, so the soft reset (new season rows) does not change the result.

### ADM-46 stats route (new)

`GET /reward-grant/admin/achievement-stats` (ADMIN, LIVE_OPS, DESIGN, LEAD; read, not audited) → `{ data: { players, tier_rc, achievements: [{ id, tiers: [{ tier, threshold, title_id, players, pct }] }], missing_titles } }`: players who reached each tier (from the tier grants), as a share of player accounts (staff excluded); the tier RC; title ids with no Item catalog row yet. Admin proxy: `GET /admin/game-config/achievements/stats`.

## 3. Missions (rules only)

`src/modules/mission/mission-board.rules.ts`: R8 weekly difficulty (SR3/SR4 Easy · SR1/SR2 Medium · SR5/SR6 Hard), R9 daily (days 1–2 Easy · 3–5 Medium · 6–7 Hard), R10 (two daily slots never share a task type), R5 (SR5 = Drift Duel wins / Elimination top 2), R6 (SR6 Drift Duel only), R13 (BPXP ramp), R14 (RC = table), and the per-pass totals. The GDD BP1/BP2 boards (`mission_boards` defaults; the independent test fixture `mission/testing/gdd-mission-boards.fixture.ts` carries the GDD RC column) validate: 24 + 56 missions, 2,640 RC, 6,500 BPXP per pass. The game still runs the legacy `missions` collection; reading `mission_boards` (progress, claim, BPXP) is M23/G06.

`MissionEvaluatorService.applyTaskProgress` takes optional `mode` + `isTop2`: Elimination SR5 counts a top-2 finish; SR6 ignores non-Duel matches. The settle caller does not pass them yet (G06).

Daily win streak max 3 (`DAILY_SR6_MAX_TARGET`, rule `streak`): GDD sync 2026-10-26 sets D24-S2 / D52-S2 to "Achieve a 3 Win Streak in Drift Duel" (was 4). Migration `20261026062816-mf5MissionBoardsDailyStreak` writes a new `mission_boards` version on databases seeded with the old 4s (a stored version with a daily streak above 3 no longer validates; until the migration runs the server serves the registry default and logs `CONFIG_PAYLOAD_INVALID`).

## 4. Unity client

`GET /config/client` → `economy` gains `ach_tier_rc`, `rank_promotion_rc`, `mission_rc_table` (display only; the server pays). No new routes, no changed responses.

**Unity checklist**
- [ ] Nothing to do now. M14 (Achievements, Rank) and M23 (Missions) read these values later; never compute RC on the client.
