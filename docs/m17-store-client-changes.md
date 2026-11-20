# M17 · Store front and RC/RG spend: client changes

GDD: Store Design (DECIDED 2026-11-13), Surfacing Engine, Discount Engine (+ Battle Pass #5a/5b 2026-11-19), Store Catalog, Currency System, Car Instance & Kit, Car Trial & Rental #12. Boards STO-01…05 (05c/05d), 09 (09b/09c), 10–13, 18 (18c), 19, 28–30, FTU-09 (canvas 5 · page 09). Backend `gdd-build`. **No migration**: new collections only (`store_orders`, `store_slots`, `store_item_stats`, `store_item_cycles`, `store_players`, `store_archive`, `store_votes`, `store_rentals`) and one new config key `store` (seeded with the Year-1 drop calendar on first read).

Rules the client relies on:
- **Prices are the server's.** The client never sends a price or a total. STO-11 shows the price from `POST /store/quote`; `POST /store/purchase` charges the server price (and refuses with `PRICE_CHANGED` if the confirmed quote no longer matches).
- **Owned items never show** (pedestals, Featured strip, Catalog, Souk, Stickers); each slot backfills per player.
- **One purchase = one transaction**: order + ledger debit + inventory grant. A retry with the same `idempotencyKey` returns the same order (`replay: true`) and charges nothing. Purchases only debit; they never credit RC.
- Every list carries `serverTime`; countdowns use it, never the device clock.
- Cars arrive **with their kit pre-installed** (Car Instance & Kit #5): kit items are owned (source `kit`) and the new car's config holds them as loadout and factory kit. Equipping / driving the bought car is the Garage (M16).

## Card (shared shape)
```json
{
  "itemCode": "string", "assetType": "string|null", "assetId": "number|null", "name": "string",
  "rarity": "string|null", "group": "car|accessories|identity|sticker|other",
  "limited": "boolean", "earnedEdition": "boolean",
  "priceRc": "number|null", "priceRg": "number|null", "listRg": "number|null",
  "deal": { "id": "string", "instrument": "daily_deal|seasonal_sale", "pct": "number", "endsAt": "string" },
  "tag": "NEW|BACK|READY_TO_OWN|DEAL|FOR_YOU|LIMITED|MOST_WANTED|REDROP_READY|DEBUT|EARNED|EVENT|TOP_SELLER|null",
  "wishlisted": "boolean",
  "modelCode": "string|null", "modelAssetId": "number|null", "kitCount": "number|null", "photos": ["number"]
}
```
- `priceRg` is the current RG price (after a live deal); `listRg` is the struck 'was' price, set only while a deal is live. `priceRc` is never discounted.
- Cars: `assetId` = car skin, `modelAssetId` = car model (3D preview via `SxModelView`, as in the Garage).

Example:
```json
{ "itemCode": "RIM-005", "assetType": "rim", "assetId": 5, "name": "Royal Mesh", "rarity": "epic", "group": "accessories",
  "limited": false, "earnedEdition": false, "priceRc": null, "priceRg": 560, "listRg": 750,
  "deal": { "id": "DSC-001:2027-02-21", "instrument": "daily_deal", "pct": 25, "endsAt": "2027-02-21T21:00:00.000Z" },
  "tag": "DEAL", "wishlisted": false, "modelCode": null, "modelAssetId": null, "kitCount": null, "photos": null }
```

## 1. Store front: `GET /store/front` (STO-01 + STO-19 band)
```json
{ "data": {
  "serverTime": "string",
  "drop": { "id": "string", "name": "string", "opensAt": "string", "endsAt": "string", "car": "Card|null", "owned": "boolean",
            "kit": [{ "itemCode": "string", "name": "string", "kitSlot": "string|null", "assetType": "string|null", "assetId": "number|null", "rarity": "string|null" }],
            "also": ["Card"] },
  "redrop": { "name": "string", "endsAt": "string", "items": ["Card"] },
  "showroom": { "pedestals": [{ "slot": "mirage|debut|curated", "slotTag": "MIRAGE|DEBUT|PICKED", "backfilled": "boolean", "card": "Card", "testDrive": { "eligible": "boolean", "available": "boolean" } }],
                "featured": ["Card"] },
  "souk": { "spotlight": { "tag": "DEBUT|BACK|EARNED|EVENT|TOP_SELLER", "card": "Card" }, "shelf": [{ "slot": "deal|shared|for_you", "card": "Card" }], "nextShelfAt": "string", "dealEndsAt": "string|null" },
  "sale": { "id": "string", "name": "string", "endsAt": "string", "items": ["Card"] },
  "footer": { "nextDrop": { "at": "string", "carCode": "string|null", "modelCode": "string|null", "modelAssetId": "number|null", "assetId": "number|null" }, "auction": null },
  "rail": { "featuredDot": "boolean", "newDrop": "boolean", "soukSale": "boolean", "soukCatalog": "boolean" }
} }
```
- `drop`, `redrop`, `sale`, `souk.spotlight`, `footer.nextDrop` may be `null`. `featured` is empty below 9 active cars (Surfacing #2).
- Next drop = silhouette + date only (the name is not sent).
- `drop.id` (DROP-##) is the internal drop id for analytics `drop_id` (EV-012 store_view); never show it.
- Shelf (per player): the Spotlight item is never also on the shelf; owned items are replaced from the shared order, keeping at least 2 RC-priced items. `featured` never repeats this week's pedestal cars. Re-Drop items are never discounted.
- `testDrive.eligible` / `rent.eligible` are false for owned cars and for Limited cars outside their window.
- Server analytics added: EV-017 `car_acquired` (store car buy), EV-028 `drop_event` (`golive` once per drop, `view` per drop page open, `first_sale`).
- Rail dots: Featured in Re-Drop week (`featuredDot`), Souk 'Sale' while a sale runs (`soukSale`).

## 2. Drop page: `GET /store/drop` (STO-02)
`{ data: { serverTime, drop, nextDrop, rail } }` (same shapes as above).

## 3. Showroom floor: `GET /store/showroom` (STO-03 Spotlight Turntable)
`{ data: { serverTime, weekEndsAt, pedestals: [...same as front...], rail } }`. 1–4 pedestals; a slot is hidden when the player owns its car and no backfill is left.

## 4. Showroom Catalog: `GET /store/catalog?sort=&rarity=&currency=&q=` (STO-04 / 04b)
- `sort`: `top` (default 'Top picks'), `price_desc`, `price_asc`, `rarity_desc`, `rarity_asc`. `rarity`: comma list. `currency`: `RC` / `RG`. `q`: name search.
- `{ data: { serverTime, poolSize, featured: ["Card"], featuredEndsAt, cars: ["Card"], total, rail } }`. `featuredEndsAt` (ISO): end of the 3-day Featured strip block (`store.surfacing.strip_refresh_days`); drives "Refreshes in". Car tags: `NEW` (drop week) > `BACK` > `READY_TO_OWN` (RC balance covers the RC price).

## 5. Souk Today: `GET /store/souk` (STO-09)
`{ data: { serverTime, spotlight, shelf, nextShelfAt, dealEndsAt, sale, rail } }`. 6 shared slots (one is the Daily Deal, `slot: "deal"`) + 2 `for_you`. A player who owns the Daily Deal item gets the next shared item at normal price.

## 6. Souk Accessories / Identity: `GET /store/souk/accessories|identity?type=&sort=&rarity=&currency=&q=` (STO-09b / 09c)
`{ data: { enabled, types: [{ "type": "rim", "count": 3 }], items: ["Card"], total, rail } }`. `types` = side list in Garage order (empty types hidden). `enabled: false` = the admin switch turned both tabs off (Store Design #24): hide the two tabs.

## 7. Stickers: `GET /store/stickers?sort=&rarity=&currency=&q=` (STO-30)
`{ data: { items: ["Card"], total, owned, rail } }`. The sticker roster is not authored yet (Store Catalog OI 1): `items` is empty until it is. Equip stays in Garage › Stickers.

## 8. Archive: `GET /store/archive?space=cars|items&sort=wanted|rarity_desc|rarity_asc&rarity=&q=` (STO-18a/b, 18c)
```json
{ "data": { "serverTime": "string", "nextRedropAt": "string|null",
  "items": [{ "card": "Card (prices null)", "voted": "boolean", "restedAt": "string", "rentable": "boolean" }], "rail": {} } }
```
Tags: `MOST_WANTED` (top voted; counts never sent) or `REDROP_READY` (rested 60+ days). Vote: `POST /store/archive/:code/vote` → `{ data: { itemCode, voted: true, created } }` (free, one per item per player; 409 `NOT_RESTING`).

## 9. Earned Editions: `GET /store/earned` (STO-28)
`{ data: { items: ["Card"], total, rail } }`. Roster SX-093 not authored yet: empty.

## 10. Car / item detail: `GET /store/item/:code?surface=` (STO-05 / 05c / 05d, STO-10)
```json
{ "data": { "serverTime": "string",
  "state": "buyable|owned|resting|not_for_sale",
  "card": "Card", "description": "string|null",
  "kit": [{ "itemCode": "string", "name": "string", "kitSlot": "string|null", "assetType": "string|null", "assetId": "number|null", "rarity": "string|null" }],
  "balances": { "rc": "number", "rg": "number" },
  "testDrive": { "eligible": "boolean", "available": "boolean" },
  "rent": { "eligible": "boolean", "available": "boolean", "prices": { "d1": "number", "d3": "number", "d7": "number" } },
  "dailyRental": { "rentalId": "string", "carCode": "string", "kind": "daily", "minutes": "number", "useBy": "string", "startedAt": "string|null", "endsAt": "string|null", "state": "granted|active|expired|converted" },
  "archive": { "voted": "boolean", "restedAt": "string" },
  "interior": "boolean" } }
```
- `testDrive` / `rent` are `null` for non-cars. `available: false` until G07 (Test Drive session, paid rental): show the CTA in its 'coming' state.
- `dailyRental` = this player's Day 5 rental of the car (STO-05c), else `null`. `archive` is set for resting items (STO-05d: no Buy; Vote, + Rent for Epic+ when G07 lands).
- `surface` (optional, analytics EV-013): `front|drop|pedestal|featured|catalog|souk|souk_catalog|stickers|archive|earned|wishlist|redrop|deeplink`.

## 11. Confirm: `POST /store/quote` (STO-11)
Body `{ "itemCode": "RIM-005", "currency": "RG" }` →
```json
{ "data": { "quoteId": "string", "itemCode": "string", "currency": "RC|RG", "price": "number", "listPrice": "number",
  "deal": { "id": "string", "instrument": "string", "pct": "number", "endsAt": "string" }, "balance": "number", "short": "number", "balanceAfter": "number", "expiresAt": "string" } }
```
`short > 0` → STO-13 (not enough RC / RG). The quote is held 10 minutes.

## 12. Buy: `POST /store/purchase` (STO-12 Granted)
Body `{ "itemCode": "RIM-005", "currency": "RG", "idempotencyKey": "<8–100 of A-Z a-z 0-9 : _ . ->", "quoteId": "<uuid, optional>" }`. Generate the key once per Buy tap and reuse it on a retry.
```json
{ "data": { "orderId": "string", "replay": "boolean", "itemCode": "string|null", "sku": "string", "currency": "RC|RG",
  "price": "number", "listPrice": "number", "deal": { "id": "string", "instrument": "string", "pct": "number" },
  "granted": [{ "itemCode": "string", "assetType": "string", "assetId": "number", "kit": "boolean" }],
  "balances": { "rc": "number", "rg": "number" } } }
```
`GET /store/orders/:orderId` returns the same shape (STO-12 reads the server grant).

Errors (body `code`):
| HTTP | code | Screen |
|---|---|---|
| 400 | `insufficient_rc` / `insufficient_rg` (+ `price`, `balance`, `short`) | STO-13a / 13b |
| 409 | `ALREADY_OWNED` | refresh the list |
| 409 | `PRICE_CHANGED` / `QUOTE_EXPIRED` (+ `price`) | back to STO-11 with the new price |
| 403 | `NOT_FOR_SALE`, `NOT_RELEASED`, `RESTING`, `LIMITED_ENDED` | refresh |
| 403 | `NOT_EQUIPPABLE` (asset id 0 on a per-car slot, hidden until BF9) | refresh |
| 400 | `CURRENCY_NOT_ACCEPTED` | — |
| 409 | `IDEMPOTENCY_KEY_REUSED`, `PURCHASE_PENDING` | new key / retry |
| 409 | `PURCHASE_REFUNDED` | the grant failed and the price was given back: refresh, buy again with a new key |
| 5xx | — | STO-29 Purchase failed → Report a Problem |

## 13. Wishlist
`GET /store/wishlist` → `{ data: ["Card"] }` · `PUT /store/wishlist/:code` · `DELETE /store/wishlist/:code` → `{ data: { itemCode, wishlisted, changed } }`.

## 14. Rentals (Day 5 drop-car rental, Car Trial #12)
- `GET /store/rentals` → `{ data: [Rental], serverTime }` (granted / active only).
- `POST /store/rentals/:id/start` (first drive starts the timer; 409 `RENTAL_ENDED`, `RENTAL_PAID_ACTIVE`). The drive itself is G07.
- Day 5 claims made before M17 (`pending_rental_system`) are granted on boot and hourly while they can still start.

## 15. Battle Pass (M23)
`POST /battle-pass/premium`, `/premium-plus`, `/catch-up` now spend RG through this pipeline (one transaction, never discounted, never RC). No client change.

## 16. Live ops (no ADM screen yet; ADM-11/12/13 are M26)
`GET /store/admin/state`, `/store/admin/rest-candidates`, `/store/admin/redrop-candidates` (ADMIN, LIVE_OPS), `POST /store/admin/archive { items: [...] }` (rest approved items). Plans go in config key `store` (drops, pedestals, Daily Deal depth / overrides, sales, Re-Drops, Souk Catalog switch, Top picks); deal and sale edits need LEAD approval.

## 17. Dev only
`STORE_TIME_OFFSET_DAYS` (ignored when `NODE_ENV=production`) moves the store clock, e.g. to test the launch drop (07 Jan 2027) before launch. Every store time in a response is on that clock, with `serverTime`.
`STORE_DEV_SALE=<25-39>` (ignored when `NODE_ENV=production`) shows an in-memory Seasonal Sale ("Dev Sale", 3 days) on up to 8 eligible Souk items while no configured sale is live, so Play Mode can show the Sale strip, row and rail dot without editing the shared config. Nothing is written (no sale slot, no deal cooldown). Deals need 30+ days past the drop, so pair it with `STORE_TIME_OFFSET_DAYS` of 85+ before launch.

## Hidden until BF9: id-0 per-car items
Rims, underglow, exhaust, trails, plate deco, engine and horn sounds use asset id 0 as the Garage's empty slot, so an
item with asset id 0 there could be bought but never equipped. Until BF9 gives the Garage an empty value apart from 0,
the store leaves these items off every surface (front, Souk shelf / For You / Spotlight / Daily Deal, Souk catalog,
Archive, Re-Drop, wishlist), `GET /store/item/:code` answers 404 and quote / purchase answer 403 `NOT_EQUIPPABLE`.
Today: ENG-001 Deep V8 Rumble, EXH-001 Spark Trail, HRN-001 Classic Horn, TRL-001 Sand Scratch, UGL-001 White Glow.
One filter does it (`isEquippableAsset` in `store/front/store-items.ts`); BF9 removes it. Orders already placed replay
as before (same key).

## Bundles paused: `store.bundles_enabled`
The `store` config key has a live-ops switch `bundles_enabled` (default `false`): Car Sets (DSC-002) and Event Sets
(DSC-004) are PAUSED for launch (Discount Engine #5). While it is off the purchase pipeline refuses bundle SKUs
(`car_set:*`, `event_set:<eventId>:BND-###`) with 403 `BUNDLES_PAUSED`, nothing charged. The client reads it from
`GET /config/client` → `data.store.bundles_enabled` (and `versions.store`) and hides bundle cards (M24 LIV-05) while off.
`StoreModule` also exports `StoreGrantService`, so M24 grants a set's items inside `spend()`'s `apply(session)` (one
transaction; Kanak hand-off §34).

## Unity checklist
- [ ] Store screens read `/store/front|drop|showroom|catalog|souk|souk/:group|stickers|archive|earned|item/:code`.
- [ ] STO-11 calls `/store/quote` and shows the server price; Buy sends `itemCode`, `currency`, `idempotencyKey`, `quoteId` (no price).
- [ ] STO-12 Granted from the purchase response (`granted`); balances chips from `balances`.
- [ ] STO-13a/b on `insufficient_rc` / `insufficient_rg`; STO-29 on 5xx.
- [ ] `NOT_EQUIPPABLE` (403) is handled like `NOT_FOR_SALE` (refresh, "not on sale").
- [ ] M24: hide LIV-05 / Event Set entries while `config/client` → `store.bundles_enabled` is false.
- [ ] Equip after buying = the M16 Garage (`PATCH /inventory/user/equip`); cars arrive with the kit on.
- [ ] Countdowns from `serverTime`; deal 'was' price = `listRg`; STO-04 "Refreshes in" from `featuredEndsAt`.
- [ ] Souk Today: while `sale` is set, show the sale strip + `sale.items` (they already carry the sale price; owned and full-price items are left out) and let the Souk scroll.
- [ ] Wishlist toggle on cards; Archive vote; Day 5 rental on STO-05c.
- [ ] Register every new screen in `SxScreenCatalog.asset`.
