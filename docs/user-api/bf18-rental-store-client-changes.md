# BF18 · Rental + Store follow-ups: client changes

GDD 2026-11-26 (Car Trial & Rental #1–3, #10, #13; Store Design #12–13; Notifications NT-013 / NT-014). Builds on G07 (`g07-rental-client-changes.md`) and M17 (`m17-store-client-changes.md`).

## New route
`POST /store/rentals/nudge/:code` (car code `CAR-###`): STO-08 (the 3rd-rental honest math) was shown for this car. From then on the car detail's `rent.nudge` is `false` for this Captain (Car Trial #10: once per car, before paying for the 3rd rental).

Response schema:
```json
{ "data": { "carCode": "string", "shown": "boolean", "first": "boolean" } }
```
Example:
```json
{ "data": { "carCode": "CAR-003", "shown": true, "first": true } }
```
`first` is `false` on a repeat call. A non-car code → 400 `BAD_ITEM_CODE`; a code that is not a store car → 403 `NOT_RENTABLE`.

## Changed fields
- `GET /store/item/:code` → `rent.nudge`: `true` only when the Captain has paid for 2 rentals of the car **and** STO-08 was not shown for it yet. Before: `history.count == 2`.

## Notifications
- **NT-013 'Your vote won'** (server, Inbox `redrop_vote` + push). In the week of a planned Re-Drop (from Monday 00:00 GST until it opens on the 3rd Thursday, 8 PM GST), every Captain who voted for one of its returning items gets one message per item: title "Your vote won", body "{item_name} is back in the Store this Thursday.", CTA View. Inbox `vars`: `{ item_name, id }` (`id` = the Re-Drop, e.g. `RD-2027-03`). Deep link `sultanx://store/drop/{id}` → the Store front (Featured page), where the Re-Drop band shows during the Re-Drop week. The push expires when the Re-Drop opens.
- **NT-014 copy** (client in-app card): "Free 10-minute test drive. Split it over as many drives as you like." (Catalog row updated; the client shows its own copy).

## Live ops (admin)
- `GET /store/admin/state` → `nextRedropSlot` (ISO): the next 3rd-Thursday instant (drop weekday + hour GST) a Re-Drop must use.
- `store` config writes: a Re-Drop that is new or moved must open on the 3rd drop weekday of its GST month at the drop hour, with id `RD-YYYY-MM` of that month; one Re-Drop per month. Otherwise 400 `CONFIG_INVALID` with `issues[].path` `redrops.N.at` / `redrops.N.id`. Rows saved before BF18 are not re-checked unless changed.
- Rentals + Test Drive config keys (for ADM-42 "Rentals and Test Drive"), all in the `store` key, `rentals` object: `test_drive_minutes` (1–60, default 10), `prices.{epic|legendary|royal}.{d1|d3|d7}` (RG, d1 < d3 < d7; defaults 150/360/650, 300/720/1,300, 500/1,200/2,100), `expiring_hours.long` (7-day rentals, default 24) and `.short` (1- and 3-day rentals, default 6) for NT-015.

## Unchanged (as built, GDD 2026-11-26 confirms)
- Test Drive budget per car, counted only while driving, split over drives (`testDrive.budgetS / usedS / remainingS`); no Training ticket, no rewards.
- A Re-Drop week is a sale window for Limited items: rentable and test-drivable (cars), buyable.
- Re-Drop votes are final: `POST /store/archive/:code/vote` again answers `created: false`; there is no undo route.
- EV-016 `rental_event` `action: grant` (Day 5) and `kind: daily | paid` on every action.

## Unity checklist
- [x] STO-08: on show, `POST /store/rentals/nudge/:code`; don't ask again on that screen.
- [x] STO-06 after every Test Drive exit (time up or Quit): kicker "Test drive complete · {driven mm:ss}", line "{m} min of test drive left. Keep going your way:" (`m` = `remainingS` rounded up to whole minutes).
- [x] NT-014 card body: the new copy (minutes from the car's `testDrive.budgetS`).
- [x] Inbox `redrop_vote`: server title / body; View → Store front.
- [x] Strings keyed in `strings_store.csv` (`key,en,ar`).
