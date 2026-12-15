# BF53 QA fix round 3 (PC-3 hand-off 2026-12-12 on build 0.9.0 (2)): client changes

Backend branch `gdd-build`. The shipped Unity client keeps working without an update: no request field was added or renamed. Two response keys were added, one key can now be `null`, some inbox variables are new, and a few server rules changed behind existing routes. One migration runs on each server.

## 1. Subscriptions: the server re-reads Google Play on the Captain's own reads (TC-378 / 379 / 380 / 387)

RTDN is not wired on dev, and the client never re-verifies a renewed subscription. `GET /iap/subscriptions` (and the vault and claim routes) now re-read Play for a subscription whose period has ended or that is in grace / on hold, at most once a minute per purchase (Redis lock `iap:sublock:google:<tokenHash>`), within 4 s; past 4 s the read answers with what is stored. A renewal, grace, hold or lapse is then visible on the next read. The profile applies a VIP lapse on read (`garage.applyVipLapse`), so the VIP title chip goes with the lapse.

No payload change.

## 2. Inbox NT-005 lapse notice (TC-896)

- `*_date` variables that hold an ISO time render as a Riyadh date, `D MMM YYYY` (for example `15 Dec 2026`), never the raw ISO.
- The lapse message carries new variables: `kind` (`vip` | `falcon` | `royal`), `plan`, `kept`, `greyed`, `stopped`, `end_date`. Older messages re-render on read.

## 3. Missions: the board keeps turning past the last catalog day (TC-290, TC-268, TC-908)

- `GET /missions/board`: the day and week follow the pass month (Mission Machine R17/R18, Riyadh clock): each pass runs one calendar month; days 29–31 repeat the week-4 board (days 22–24); BP2 uses catalog days 29–56 and weeks 5–8. Before, a season past its last board day froze on day 56.
- The board holds at most 2 dailies and 6 weeklies (lowest `missionId` keeps the slot). Extra catalog rows are logged once per season, day and week. The extra 7th weekly on dev is catalog data (admin).
- Each board item has a new key `matchType`: `"SINGLE_MATCH"` | `"CUMULATIVE"` | `null`.

## 4. Achievements: earned tiers are kept for life (TC-277)

A tier reached in a settled match is written to `unlockedTiers` at once, so a streak that resets (ACH-002 on a loss) keeps the tier and its title. Migration `20261212120000-bf53AchTiersKept` adds the tiers already granted (`reward_grants` kind `achievement_tier`) that the progress rows lost; `down` removes only what it added.

No payload change.

## 5. Match History rows (TC-163 / 165 / 166)

`GET /profile/history` and `GET /profile/:playerId/history`: `started_at` is now `string | null` (an ISO time, `null` when the row has none). Numbers are whole numbers; a stored numeric string is read as a number. Same keys.

## 6. NT-014 test-drive card (TC-123)

The Store pedestal's `testDriveCard` now follows Notifications NT-014: only for Captains with 10+ completed matches, and only in a session after the one in which the car was first seen on the pedestal (the first view is stored as `seenAt` on the test-drive row). The 14-day cap and "never after a test drive" are unchanged. A new Captain's first Store visit shows no card.

No payload change.

## 7. Wishlist: Royal Coins items only (TC-476)

`PUT /store/wishlist/:itemCode` for an item with no Royal Coins price (Royal Gold only, for example `DEC-006`) now answers **400** `{ code: "WISHLIST_RC_ONLY" }` (Tycoon #9 "Wishlist any RC item", ECO-05d). `DELETE` still works, so a row added before the fix can be removed. No payload change.

## 8. Drop Day: the weekly slot before live ops sets up its drop (TC-417)

`GET /plates/drops`: when no drop is upcoming, the list gains one entry for the next weekly slot (`plates.drop_day`, default Sunday 8 PM GST, Number Plate Economy #34): `{ id, startsAt, endsAt, state: "upcoming", reminded, plates: [] }`. Its `id` is a slot id (an ObjectId made from the slot time). `POST` / `DELETE /plates/drops/:id/remind` work on it (404 for any slot other than the next one, 400 `NOT_UPCOMING` once it has passed). When live ops later sets up the drop on that slot, the reminder carries over (`reminded: true` on the real drop, one NT-035 push with the real drop id); clearing the real drop's reminder clears it too. Same keys.

## 9. Crew: emblem count on the public page (TC-903)

`GET /crew/me` and `GET /crew/:id` gain two keys: `emblemsOwned` (Rukn plus every season Tier the crew earned, Crew System #13) and `emblemsTotal` (Rukn plus the 5 Tiers of every season up to the current one, never below `emblemsOwned`). SOC-15 shows them as "Emblems 7 / 10". An older server sends neither; the client then shows "—".

## 10. Help Centre: Purchases articles (TC-906)

No API change. The `help_centre` defaults gain the article `rental_lease_ended` ("A rental or plate lease ended"). Migration `bf53HelpCentrePurchases` updates a stored `help_centre` config: EN title "Cancel Sultan's VIP Circle or a Vault" and the new article. After it runs, restart the API or wait about 5 minutes for the Redis cache.

## Run on each server

`npm run migrate:up` (adds `bf53AchTiersKept` and `bf53HelpCentrePurchases`).

## Unity checklist

- [x] Missions: SR2 single-match "how it counts" copy uses `matchType` (BF53 `ProgressionRules.HowKey`).
- [x] Inbox: the NT-005 lapse CTA and the Treasury row use `kind` / `plan` (BF53 `InboxPresenter`).
- [x] History: `ProfileHistoryRow.started_at` is a nullable string already; nothing to change.
- [x] Subscriptions, achievements, NT-014: no client change.
- [x] Wishlist: no heart and no add on a Royal Gold-only item (BF53 `StoreModel.Wishable`, `StoreFlow.CanWish`).
- [x] Drop Day: the Next strip and "Opens in" use the slot entry; Remind me shows only for an entry with an `id`; an older server's list (no slot) falls back to `PlatesModel.ScheduledDrop` from `schedule` + `serverNow`.
- [x] Crew: SOC-15 Emblems reads `emblemsOwned` / `emblemsTotal`, "—" when missing (BF53 `CrewFlow.EmblemCount`).
- [x] Help Centre: no client change.
