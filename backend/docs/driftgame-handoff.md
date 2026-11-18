# What the admin restructure needs from DriftGame

The admin (`DriftGameAdmin`) shares MongoDB and Redis with DriftGame. As the admin moves to the GDD, a few changes have to land on the DriftGame side. Each row says which admin work waits on it.

| # | Need | Why | Admin work blocked |
|---|---|---|---|
| 1 | Add staff roles `MARKETING=4`, `VIEWER=5`, `LEAD=6`, `SUPPORT=7` to `UserRole` and `STAFF_ROLES` (`modules/user/schemas/user.schema.ts`). Keep `ADMIN=1`, `LIVE_OPS=2`, `DESIGN=3`. | Both apps write `users.role`, and the admin now uses this shared enum. Without the new values, DriftGame's mongoose enum would reject saves of those staff documents, and `isStaffRole` would show those staff in player-facing lists. | Running the admin migration `20261021120000-staffRolesSharedEnum` |
| 2 | Add `MARKETING`, `VIEWER`, `LEAD`, `SUPPORT` to the `admin_audit_log.role` type. | The admin will write its audit rows to the same log. | Admin global audit (A2) |
| 3 | Read Car Grab only from the `club_car_grab` config key, not the `carGrabConfigs` collection. | Two live sources today. | Retiring the admin Car Grab page (B1) |
| 4 | Merge `feature/newStore`. | The admin store editors are built on its schemas. | Catalog & Store (C2) |
| 5 | Battle Pass schema. | No pass/tier model exists yet. | Battle Pass editor (C1) |
| 6 | Live-event model. | Live Events Rules 1–9. | Live Events calendar (D) |
| 7 | Reports/moderation and support-ticket collections. | Friend Rules 26–29, Customer Support Rules 3–15. | Moderation, appeals and tickets (D) |
| 8 | **Superseded (M13).** Suspension reason and length live in DriftGame's `suspensions` collection, read through `/support/admin`, not on `users`. Was: suspension reason and duration on `users`. | Customer Support Rule 11. | Suspension UI (C3) |
| 9 | T35 season rollover route, T36 anti-cheat release/void. | Settlement logic stays in DriftGame. | Rollover (C1), anti-cheat actions (C3) |
| 10 | `MaintenanceService` and `VersionPolicyService` react to `config:changed` for `maintenance` / `version_policy` (`RemoteConfigService.onChange`) and push the same socket events (`maintenance:status`, legacy `undermaintainance:status`) they push for their own admin routes. | Those events are sent from DriftGame's process today, so an admin write of the key alone would reach players only at the next config fetch. The admin keeps both keys read-only until then. | Maintenance & Version page (B2) |
| 11 | Keep `SOFT_LAUNCH` the same in both apps' env. | The A/B guard (Elimination R15) reads it on both sides. | A/B registry edits |
| 12 | **Done** (DriftGame `main`: `deleteUserAllData` anonymises, "Deleted Captain"). Anonymise instead of purge in `deleteUserAllData`: strip identity from match history and leaderboard rows, keep other players' history. | Legal & Privacy Rule 3. The admin's delete mirrors DriftGame's purge and will follow when DriftGame changes. | Player deletion (C3) |
| 13 | Count `game-open` days on the Riyadh clock (`toUtcOpenDay` uses UTC). | Game Modes Rule 28: one server clock, Asia/Riyadh. The admin mirrors DriftGame. | — |
| 14 | Confirm the admin should edit reward rules v2 (`scoreConfigs.rules`). | The GDD reward tables live there; the admin's legacy score-config fields (`softCurrencyRatio` 0.1, `matchDrawExp` 15) differ from the GDD (0.2, 18) but match DriftGame's legacy defaults. | Scoring editor (B5) |
| 15 | Missions: add pass ownership and numeric `bpxp` + `rc` rewards (Mission Machine R1–R18). | Missions still pay a GameData item (`rewardId`), and there is no pass to attach them to. | Mission boards per pass (C1) |
| 16 | Seasons as 2 calendar months on the Riyadh clock, with passes and a grace end (Rank_Algorithm KP3, BP R1). | `seasons` still has `totalWeeks` and an `isActive` flag; `season_calendar` is only read by the Prosperity Index. | Season editor (C1) |
| 17 | Player level LXP cost: GDD Level_Rewards says 100 × level, capped at 50. | DriftGame ignores `playerLevels.xpToLevel` and uses `LEVEL_BASE_XP × LEVEL_MUTIPLIER^(level−1)` from env, so the admin field has no effect. | Player Level editor (C1) |
| 18 | Push the `inbox:unread` socket count for rows the admin writes (for example on a Redis channel DriftGame listens to). | The admin writes `admin_notice` rows directly; players see them on their next Inbox fetch, but the badge does not update live. | Inbox notices (C3), optional |
| 19 | Wire `AntiCheatValidationService.validateMatch` into settlement. | It is never called, so no flags are created yet; the admin's review queue stays empty. | Anti-cheat queue (C3) |
| 20 | Crew emblems as catalog ids CEM-001…010 plus seasonal emblems, and the Crew EXP unlock ladder (25k/100k/250k/500k/1M) in `crew-configs` (Crew R1–R16). | `crew-configs` still stores numeric `emblemIds` 1–8; both apps share the schema. | Crew Config (C5) |
| 21 | **Done** (DriftGame `main`: `crew-season-score` averages qualified members' season RXP). Crew season score as the average RXP of current members, at least 3 members to rank (Crew R11). | `crew-season-scores` sums RankXP deltas today; the admin only displays it. | Crew leaderboard view (C5) |
| 22 | Never reuse a `popups` id: reject a new draft whose `POP-###` id appeared in an earlier version of the key but is not in the live version. Rolling back to an older version stays allowed. | `popupsSchema` only rejects duplicates within one payload, so a removed popup's id can come back on a different popup. `/config/client` only sends the caps (`cooldown_h`, `per_day`, `per_window`) and the Unity client applies them, likely by `id`, so the new popup could inherit the old one's cooldown and counts. The admin's Lobby popups form already allocates above every saved id, but "Edit as JSON" and other callers can still reuse one. | — (admin side already guarded, ADM-07) |
| 23 | Raise `lobby.club.room_min` from `.min(1)` to `.min(6)` (`config/keys/lobby.schema.ts`). | Drift Club #61–62 close joins in the last 5 min and challenges in the last 3 min, so a room of 5 min or less takes no Captains after creation. The admin form now floors it at 6, but "Edit as JSON" still sends whatever is typed. | — (admin form already guarded, ADM-05 MF9) |
| 24 | **Open until deployed.** Merge M13 (`Update-Back-as-per-GDD`, `04c7531`: `/support/admin/*`) into DriftGame `main` before the admin's M13 goes live. | The admin's Suspend, Ban Appeals, Support Tickets and Suspensions card only forward to `/support/admin`, which DriftGame `main` and `gdd-build` don't have yet, so all of them return 404. | All of M13 (ADM-17b, ADM-18b, ADM-20, ADM-21) |
| 25 | **Fixed in DriftGame, not deployed** (`APPEAL_USE_DECISION`). Refuse a plain reply on an appeal ticket: `POST /support/admin/tickets/:ticketNo/reply` (`SupportService.reply` → `addSupportLine` → `repo.addReply`) should return 400 when `source` is `appeal`, so only `/appeals/:ticketNo/decision` can close one. | Tested locally: a reply with `status: resolved` on an appeal closes it with `decision: null`. The suspension stays active, the player has used their one appeal, and Uphold/Reverse then returns 400 "already resolved". | — (the admin's ADM-21 view now shows no reply box on appeals and links to ADM-20) |
| 26 | **Fixed in DriftGame, not deployed** (`findPlayerByPlayerId`). Find suspended players in `SuspensionService.historyOfPlayer`. It uses `users.findUserByPlayerId`, whose query requires `accStatus: ACTIVE`; use a lookup that also returns blocked player accounts (staff still excluded). | Tested locally: `GET /support/admin/players/:playerId/suspensions` returns 404 `PLAYER_NOT_FOUND` while the player is suspended, the exact case Support opens it for. | ADM-17b Suspensions card on Player Lookup |
| 27 | **Fixed in DriftGame, not deployed** (`findStaffNames`; the admin shows `Support · <name>` when it arrives). Return staff names in the ticket and appeal threads: `SupportService.playerRefs` uses `getProfilesByMongoUserId`, which skips staff, so `messages[].staff` is `{ player_id: null, username: null }`. Resolve staff ids too (for example `firstName`), or send `null`. | The admin can't show which agent replied. It used to label these replies "Deleted account" and now shows just "Support". | — (admin shows "Support" until then) |
| 28 | **Still open** (not in the DriftGame working tree as of 2026-11-04). `adminAppeals`: count `total` the same way as `data`. Rows whose suspension is missing are dropped from `data` but still counted in `total`. | The ADM-20 grid would show more rows than it lists and page wrongly. Rare: only when a suspension row is gone. | — |
| 29 | **Fixed in DriftGame, not deployed** (suspension created first, `undoSuspend` on failure). `suspendFromCase`: create the suspension before `closeAsSuspended`, or reopen the case when the insert hits the duplicate key. | Today the case is closed first. If a second staff member suspends the same player at the same moment, the duplicate-key path returns "already suspended", but the case stays closed as suspended with no suspension of its own. | — |
| 30 | **Done on both sides, DriftGame not deployed.** `users.bannedAt`: the admin sets it on Users block, staff deactivate and creating an account already blocked, and clears it on unblock. DriftGame never lifts a ban when a suspension ends, and Suspend refuses any account that isn't ACTIVE (`ACCOUNT_NOT_ACTIVE`). Unblock removes the ban, not the suspension: a player with an active suspension stays BLOCKED, and the admin says until when. | `accStatus` is shared by bans, suspensions and deletion, so ending a suspension could otherwise un-ban a player. No backfill: players banned before this have `bannedAt: null`, but Suspend already refuses them. Deploy DriftGame first, then the admin. | Ending a suspension early without an appeal would need a new game route (for example `POST /support/admin/suspensions/:id/lift`); not built. |
| 31 | **Done on both sides, DriftGame not deployed** (Customer Support rule 17). `POST /support/admin/players/:playerId/ban` `{ reason: harassment \| offensive_profile \| cheating, note? }` (Support + Admin): a ban is a suspension case `SX-BAN-*` with no end date. It blocks the account, clears `bannedAt` (so an appeal Reverse reinstates), ends the session; 409 `ALREADY_SUSPENDED`, 400 `ACCOUNT_NOT_ACTIVE` while deleting, 404 `PLAYER_NOT_FOUND`. The admin's Users → Block on an active Captain now needs a reason category and calls it with the staff token; it no longer sets `bannedAt` for Captains. Staff deactivate still sets `bannedAt`. Saving an already-suspended Captain opens no second case; a legacy block (`bannedAt`, no case) stays as it is unless a reason is sent. | Rule 17: a banned Captain gets APP-12 like a suspended one (appeal once, Report a problem, status line). The old block wrote no case, so APP-12 had no data and no support token, and Send failed. | Deploy DriftGame first: until then Users → Block on a Captain returns 404 from the game. |
| 32 | **Open (M23).** `battlePassesSchema`: reject an item code used on more than one slot of the same pass (free or premium track), with a path on the second slot. | Tested locally: BP2 with EXH-013 on T2 premium and T30 free passes `POST config/admin/battle_passes/validate`. A player would claim an item they already own. The admin's Pass editor now blocks Send for approval on it (Rule 14 check), but Save draft and "Edit as JSON" still send it. | — (admin editor guarded, ADM-40b) |
| 33 | **Open (M23).** `liveBattlePassChange`: ask for LEAD approval when a pass's `test_rewards` changes, live or not (or when it turns on for any pass but the S1 test pass). | Tested locally: switching scheduled BP2 to `test_rewards: true` needs no approval. On a test pass `payTier` grants no item, but `buyPremium` / `buyCatchUp` still charge RG, so players would pay 1,200 RG for nothing once the month starts. The admin's Pass editor now shows a red warning, but can't require the sign-off. | — (admin warns, ADM-40b) |

## One-time database cleanup (admin side, needs a go-ahead)

Before this restructure, the admin's leaderboard schema created three non-partial indexes on the shared `leaderboard` collection: `gameMode_1_dailyRankXp_-1__id_1`, `gameMode_1_weeklyRankXp_-1__id_1` and `gameMode_1_seasonRankXp_-1__id_1`. The admin now declares DriftGame's partial indexes instead, so those three are unused and can be dropped from each database where they exist.

## Remote config writes

The admin writes `config_entries` exactly as `RemoteConfigService` does:
1. Validate with the same zod schemas (copied to `src/modules/game-config/driftgame/`; `npm run config:check-sync` fails on drift).
2. Run the same Prosperity and A/B guards.
3. Insert the draft, then retire the old version and activate the new one.
4. Write an audit row.
5. `DEL config:active:<key>`, then publish `config:changed` `{"key","version"}`.

Editors come from DriftGame's registry: ADMIN plus the listed roles.

## Staff role values

| Value | Role | Owner |
|---|---|---|
| 1 | ADMIN | both |
| 2 | LIVE_OPS | both |
| 3 | DESIGN | both |
| 4 | MARKETING | admin |
| 5 | VIEWER | admin |
| 6 | LEAD | admin |
| 7 | SUPPORT | admin |

DriftGame's `AdminGuard` lets ADMIN through and checks listed roles only, so the extra values grant nothing on the game API.
