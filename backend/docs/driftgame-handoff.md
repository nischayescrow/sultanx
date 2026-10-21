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
| 8 | Suspension reason and duration on `users`. | Customer Support Rule 11. | Suspension UI (C3) |
| 9 | T35 season rollover route, T36 anti-cheat release/void. | Settlement logic stays in DriftGame. | Rollover (C1), anti-cheat actions (C3) |
| 10 | `MaintenanceService` and `VersionPolicyService` react to `config:changed` for `maintenance` / `version_policy` (`RemoteConfigService.onChange`) and push the same socket events (`maintenance:status`, legacy `undermaintainance:status`) they push for their own admin routes. | Those events are sent from DriftGame's process today, so an admin write of the key alone would reach players only at the next config fetch. The admin keeps both keys read-only until then. | Maintenance & Version page (B2) |
| 11 | Keep `SOFT_LAUNCH` the same in both apps' env. | The A/B guard (Elimination R15) reads it on both sides. | A/B registry edits |
| 12 | Anonymise instead of purge in `deleteUserAllData`: strip identity from match history and leaderboard rows, keep other players' history. | Legal & Privacy Rule 3. The admin's delete mirrors DriftGame's purge and will follow when DriftGame changes. | Player deletion (C3) |
| 13 | Count `game-open` days on the Riyadh clock (`toUtcOpenDay` uses UTC). | Game Modes Rule 28: one server clock, Asia/Riyadh. The admin mirrors DriftGame. | — |
| 14 | Confirm the admin should edit reward rules v2 (`scoreConfigs.rules`). | The GDD reward tables live there; the admin's legacy score-config fields (`softCurrencyRatio` 0.1, `matchDrawExp` 15) differ from the GDD (0.2, 18) but match DriftGame's legacy defaults. | Scoring editor (B5) |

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
