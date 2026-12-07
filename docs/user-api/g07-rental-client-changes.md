# G07 · Test Drive + rental: client changes

GDD: Car Trial & Rental (all rules), Store Catalog #1, Store Design #11, Surfacing #8 / #22 / #24, Discount Engine #5 (rentals never discounted, priced off the list price), Legal › Monetization Disclosures (rental checkout), Notifications NT-014 / NT-015 / NT-016, Daily Reward #15, Car Instance & Kit #7–#9, Garage (INV-02 rented / rental-ended), Analytics EV-005 / EV-015 / EV-016. Test Drive budget: Ashish 2026-10-22 (Module_Plan O1). Boards STO-05b, STO-06, STO-07, STO-08, INV-02 (canvas 5). Backend `gdd-build`. **No migration**: one new collection (`store_test_drives`), new fields on `store_rentals`, a new part `rentals` of the `store` config key (defaults when unset).

Rules the client relies on:
- **The server runs rentals and Test Drives.** Prices, terms, timers, the Test Drive budget and the wallet are the server's. The client never sends a price.
- **A rented car is a normal car while it runs.** It is in `GET /inventory/user` (`owned_cars` / `owned_carSkins`) and in `GET /inventory/user/items` with `source: "rental"`, its kit items too, with a car config that has the kit on. The Garage, the race, and every mode (ranked too) drive it like an owned car (Car Trial #7). Pick it with `PATCH /inventory/user/equip { slot: "car" }`.
- **At the end of the term** (Car Trial #8) the car, its kit and its placements leave: owned accessories and the plate stay owned. If it was the driven car, the server moves the driven car to an owned one. Re-read the inventory (`UserInventoryManager.GetUserInventory(true)`) when a rental ends. The legacy bridge revokes cars that leave `owned_cars`.
- **A Test Drive car is a timed car too** (`source: "test_drive"`), only while the drive runs. The server makes it the driven car and puts the Captain's car back at the end.
- **The Store never counts `rental` / `test_drive` rows as owned.** The car stays buyable. Buying it while rented converts it: the rows become `store` / `kit`, the customization stays, and the full price is charged (fees are not credited, Car Trial #9).
- Timers use `serverTime` / `endsAt`, never the device clock.

## Config (`store.rentals`, admin / live ops; no ADM board yet → M26)
```json
{ "test_drive_minutes": 10,
  "prices": { "epic": { "d1": 150, "d3": 360, "d7": 650 }, "legendary": { "d1": 300, "d3": 720, "d7": 1300 }, "royal": { "d1": 500, "d3": 1200, "d7": 2100 } },
  "expiring_hours": { "long": 24, "short": 6 } }
```
Terms are fixed at 1 / 3 / 7 days (Car Trial #6). Rare cars have no row: they are never rented.

## Car detail `GET /store/item/:code` (cars): new / changed keys
```json
{
  "testDrive": { "eligible": "boolean", "available": "boolean", "budgetS": "number|null", "usedS": "number|null", "remainingS": "number|null" },
  "rent": {
    "eligible": "boolean", "available": "boolean",
    "prices": { "d1": "number", "d3": "number", "d7": "number" },
    "rental": "Rental|null",
    "history": { "count": "number", "rg": "number" },
    "nudge": "boolean"
  },
  "dailyRental": "Rental|null"
}
```
- `testDrive.eligible`: the Store offers Test Drive. Every car on sale qualifies, Rare included (Store Catalog #1). It is never offered on an owned or rented car, a resting car, or a Limited car outside its window. `available` is false once `remainingS` is 0. Label it with the time left (e.g. "Free · 7 min left"). The budget counts only driven seconds and can be split over several drives.
- `rent.eligible`: Epic+ RG cars on sale, or resting in the Archive (not Limited) (Car Trial #4–#5). `prices` are the server's (never discounted, even during a sale on the car).
- `rent.rental`: the paid rental shown on STO-05b: the running one (`state: "active"`), else the last one (`expired` = rental-ended → Buy + Rent again).
- `rent.history`: this Captain's paid rentals of the car so far. `nudge: true` means the next rental is the 3rd: show STO-08 before checkout with "Rented {count+1}× for {rg + price} RG · Buying keeps it forever: {price RG}" (Car Trial #10, NT-016, once per car).
- `dailyRental`: the Day 5 rental only (unchanged shape).
- Pedestals (`/store/front` `showroom.pedestals[]`, `/store/showroom` `pedestals[]`): each has the same `testDrive` object, plus `testDriveCard: boolean`. That flag puts NT-014 "Test drive the {car}" on the pedestal car, next to Buy / Rent. Call `POST /store/test-drives/card/:code` when the card shows; the server holds it back for 14 days and stops it once the car was test-driven.

`Rental`:
```json
{ "rentalId": "string", "carCode": "string", "kind": "daily|paid", "minutes": "number", "useBy": "string",
  "startedAt": "string|null", "endsAt": "string|null",
  "state": "granted|active|expired|converted|replaced",
  "days": "number|null", "priceRg": "number|null", "rentalN": "number|null", "endedAt": "string|null" }
```

## Rent (STO-07) `POST /store/rentals`
Body: `{ "carCode": "CAR-###", "days": 1|3|7, "idempotencyKey": "8–100 of A-Z a-z 0-9 : _ . -" }`

Response:
```json
{ "data": { "orderId": "string", "replay": "boolean", "rental": "Rental", "price": "number", "balances": { "rc": "number", "rg": "number" } } }
```
Example:
```json
{ "data": { "orderId": "6741…", "replay": false, "price": 360,
  "rental": { "rentalId": "6741…", "carCode": "CAR-003", "kind": "paid", "minutes": 4320, "useBy": "2026-11-23T05:00:00.000Z",
    "startedAt": "2026-11-23T05:00:00.000Z", "endsAt": "2026-11-26T05:00:00.000Z", "state": "active",
    "days": 3, "priceRg": 360, "rentalN": 1, "endedAt": null },
  "balances": { "rc": 1200, "rg": 640 } } }
```
- One order + RG debit + the car in, all in one transaction. A retry with the same key returns the same rental and charges nothing (`replay: true`). It never credits RC.
- Renting again resets the term: the new term starts now (Car Trial #6). A running Day 5 rental of the car ends (`replaced`): rentals never stack (#12).
- The STO-07 expiry line is `now + days` at confirm; the response's `endsAt` is the real one.
- Errors: `400 insufficient_rg { price, balance, short }` (→ STO-13b), `400 BAD_TERM`, `400 BAD_IDEMPOTENCY_KEY`, `403 NOT_RENTABLE` (Rare / Limited outside its window / not a store car), `409 ALREADY_OWNED`, `409 IDEMPOTENCY_KEY_REUSED`, `409 PURCHASE_PENDING`.

## Rentals list `GET /store/rentals`
```json
{ "data": ["Rental (granted / active)"], "ended": ["Rental (expired in the last 7 days, notice not seen)"], "serverTime": "string" }
```
- A term that ran out ends on this read (and within a minute in any case).
- `ended` drives the INV-02 rental-ended notice ("{car} rental ended · your accessories and plate are back", Make it yours + Rent it where rentable). After showing it, call `POST /store/rentals/:id/seen`.
- `POST /store/rentals/:id/start` (Day 5): now also puts the car in. New refusal: `409 ALREADY_OWNED`. The others stay the same (`RENTAL_ENDED`, `RENTAL_PAID_ACTIVE`).

## Test Drive (STO-06)
1. `POST /store/test-drives { "carCode": "CAR-###" }` →
```json
{ "data": { "sessionId": "uuid", "carCode": "string", "carSkinAssetId": "number", "carModelAssetId": "number",
  "budgetS": "number", "usedS": "number", "remainingS": "number", "serverTime": "string" } }
```
   The car is now in the inventory and is the driven car. Re-read the inventory, then start Training (`UI_Manager.BT_Mode_Solo`). **Open no Training ticket in a Test Drive:** no rewards (Car Trial #1).
2. Every ~15 s while in the Training scene: `POST /store/test-drives/:sessionId/beat { "drivenS": <seconds driven since the last report> }` →
   `{ "data": { "budgetS", "usedS", "remainingS", "ended": "boolean" } }`. Count only while driving (not paused, not loading). Each report is capped by the server at the real time since the last one (+5 s) and at what is left. `ended: true` means the budget ran out and the server closed the drive: end the session.
3. Quit or time up: `POST /store/test-drives/:sessionId/end { "drivenS": <since the last report> }` → the same shape with `ended: true`. The car leaves and the Captain's car is back; re-read the inventory. A drive with no report for 2 min is closed by the server (app closed).
4. Time up mid-drive → home → Store car detail → STO-06: "Make it yours" (Buy at its price) + "Rent it" (1 · 3 · 7 days from `rent.prices.d1`, only if `rent.eligible`). Early quit → Store car detail with the time left.
- Errors: `403 NOT_TEST_DRIVABLE`, `409 ALREADY_OWNED`, `409 RENTED` (drive it from the Garage), `409 TEST_DRIVE_USED { budgetS, usedS, remainingS }`, `409 TEST_DRIVE_OPEN`, `404 TEST_DRIVE_ENDED` (beat after the end).

## Notifications
- **NT-015 'Keep your build'** (server, Inbox `rental_expiring` + push). It goes out 24 h before a 7-day rental ends and 6 h before a 1- or 3-day one ends, once per rental, and never after a mid-term buy. Deep link `sultanx://garage/rental/{CAR-###}` → the Garage Car tab on that car (or its Store detail if it has ended).
- **NT-014** (client in-app card on the Store pedestal car): see `testDriveCard` above. The GDD's 'Engaged' audience (SG-02) is not stored yet (M07), so it is not applied.
- **NT-016 / STO-08** (client in-app at the 3rd rental): see `rent.nudge`. The server logs `rental_event nudge_3rd` when the 3rd rental starts.

## Analytics (server-emitted)
- EV-015 `test_drive` `{ action: start|end, car_model, car_theme, duration_s, completed }` (per drive; `completed` = the budget is used up).
- EV-016 `rental_event` `{ action: grant|start|expire|convert|nudge_3rd, car_model, days, rg, rental_n, kind: daily|paid }`.
- EV-005 `currency_spend` `sink: "rental"` for a paid rental. A rental sends no `car_acquired`.
- A paid rental of a resting car is a Re-Drop vote of its round (Store Design #11; Surfacing #24).

## Unity checklist
- [ ] STO-05 Test drive button: label from `testDrive.remainingS`; off when `!available`. Start → re-read the inventory → Training with that car. No ticket. Report driven seconds. End on time up / quit → home → STO-06.
- [ ] STO-07 Rent: 1 / 3 / 7 terms with `rent.prices`, expiry line, "Rental fees do not count toward buying this car. Buying later costs the full {price} RG." Confirm → `POST /store/rentals` → re-read the inventory.
- [ ] STO-08 before checkout when `rent.nudge`.
- [ ] STO-05b on `rent.rental.state == "active"` (or the Day 5 rental): "Rented · ends in …", Buy (full price), Rent again (resets the term).
- [ ] Day 5 "Drive now" → `POST /store/rentals/:id/start` → re-read the inventory → Garage on that car.
- [ ] Garage INV-02: rented cars (`source: "rental"`) tagged RENTED, "Rented · 2d 14h left", Make it yours → STO-05b. A rented car's kit items are not offered on other cars. Rental-ended notice from `GET /store/rentals` `ended` → `/seen`.
- [ ] NT-014 card on the pedestal car when `testDriveCard`; `POST /store/test-drives/card/:code`.
- [ ] Deep link `garage/rental/{car}`.
- [ ] Register new screens in `SxScreenCatalog.asset`.
