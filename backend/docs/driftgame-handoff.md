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
