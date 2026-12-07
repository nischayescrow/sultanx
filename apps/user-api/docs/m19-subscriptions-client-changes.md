# M19 · Subscriptions: Vaults and Sultan's VIP Circle (client changes)

Falcon Vault ($4.99/week: 250 RG now + 75 × 6), Royal Vault ($14.99/month: 750 RG now + 50 × 30, every term), Sultan's VIP Circle ($9.99/month, no currency). The client sends **only** a product id and the Play purchase token; every amount, state and date comes from the server. No subscription ever credits RC. Prices on the buttons come from the billing SDK (store-localised); no per-day prices, no RG per $.

All routes need the Bearer token.

## 1. `GET /iap/subscriptions` (STO-21, STO-22, LOB-01k)

```json
{ "data": {
  "store": "string", "accountLinked": "boolean", "obfuscatedAccountId": "string|null",
  "products": [ { "kind": "string", "productId": "string", "name": "string", "period": "string",
                  "instantRg": "number", "dailyRg": "number", "claims": "number", "totalRg": "number" } ],
  "holdings": { "falcon": "Holding|null", "royal": "Holding|null", "vip": "Holding|null" },
  "vip": { "active": "boolean", "renewsAt": "string|null", "endsAt": "string|null", "season": "number|null",
           "memberCar": "Reward|null", "accessory": "Reward|null", "memberCarOwned": "boolean",
           "perks": { "rgPackBonusPct": "number", "plateEarlyHours": "number", "supportHours": "number" } } } }
```
`Holding` = `{ "kind", "productId", "state", "active", "autoRenewing", "renewsAt", "endsAt", "claimed", "claims", "claimable" }`; `Reward` = `{ "code", "name", "rarity", "assetId", "assetType", "modelAssetId", "kitCount" }`.

```json
{ "data": {
  "store": "google_play", "accountLinked": true, "obfuscatedAccountId": "9f2c…64 hex",
  "products": [
    { "kind": "falcon", "productId": "falcon_vault", "name": "Falcon Vault", "period": "week", "instantRg": 250, "dailyRg": 75, "claims": 6, "totalRg": 700 },
    { "kind": "royal", "productId": "royal_vault", "name": "Royal Vault", "period": "month", "instantRg": 750, "dailyRg": 50, "claims": 30, "totalRg": 2250 },
    { "kind": "vip", "productId": "vip", "name": "Sultan's VIP Circle", "period": "month", "instantRg": 0, "dailyRg": 0, "claims": 0, "totalRg": 0 } ],
  "holdings": {
    "falcon": null,
    "royal": { "kind": "royal", "productId": "royal_vault", "state": "active", "active": true, "autoRenewing": true,
               "renewsAt": "2026-12-31T07:00:00.000Z", "endsAt": "2026-12-31T07:00:00.000Z", "claimed": 12, "claims": 30, "claimable": 1 },
    "vip": null },
  "vip": { "active": false, "renewsAt": null, "endsAt": null, "season": 1,
           "memberCar": { "code": "CAR-M01", "name": "VIP Member Car", "rarity": "legendary", "assetId": 801, "assetType": "car_skin", "modelAssetId": 1004, "kitCount": 6 },
           "accessory": null, "memberCarOwned": false,
           "perks": { "rgPackBonusPct": 10, "plateEarlyHours": 2, "supportHours": 24 } } } }
```
- `state`: `active` · `canceled` (auto-renew off, paid until `endsAt`) · `grace` (payment retry; still active) · `on_hold` · `paused` · `expired` · `pending` · `revoked` (the current term was refunded).
- STO-21 active card: "Active · renews {renewsAt}" + "{claimed} of {claims} days claimed". STO-22b: "You're in · renews {renewsAt}". LOB-01k crown: `vip.active`.
- Guests (`accountLinked: false`): STO-21c / STO-22c link gate; never start a purchase.

## 2. `POST /iap/google/subscription/verify`
Body `{ "productId": "royal_vault", "purchaseToken": "<Play token>" }` (nothing else: unknown fields → 400). Pass `obfuscatedAccountId` to the Play billing flow. Answer = the §1 view. Safe to repeat: send every unacknowledged / re-delivered subscription purchase again at launch (restore). Errors (`{ code, message }`): `guest_must_link` 403, `unknown_product` 400, `purchase_invalid` 400, `purchase_pending` 409, `test_purchase_refused` 400, `account_mismatch` 400, `token_used` 409, `verify_busy` 409, `iap_not_configured` / `store_unavailable` 503. Acknowledge is done by the server; the client does **not** consume subscriptions.

## 3. `GET /iap/vaults` and `POST /iap/vaults/claim` (LOB-05)
```json
{ "data": { "vaults": [ { "kind": "string", "productId": "string", "name": "string", "active": "boolean", "dailyRg": "number",
  "readyClaims": "number", "readyRg": "number", "claimed": "number", "claims": "number", "claimedToday": "boolean",
  "nextClaimAt": "string|null", "renewsAt": "string|null", "endsAt": "string" } ] } }
```
```json
{ "data": { "vaults": [ { "kind": "falcon", "productId": "falcon_vault", "name": "Falcon Vault", "active": true, "dailyRg": 75,
  "readyClaims": 2, "readyRg": 150, "claimed": 1, "claims": 6, "claimedToday": false,
  "nextClaimAt": null, "renewsAt": "2026-12-08T07:00:00.000Z", "endsAt": "2026-12-08T07:00:00.000Z" } ] } }
```
- Only vaults the Captain holds or still has banked claims in are listed (empty list = no pill).
- One claim unlocks per Asia/Riyadh day from the purchase day; missed days bank and come in one claim ("2 days banked · one claim"); at the term's end the rest of its 6 / 30 claims unlock (Royal always 2,250 RG per term). A paid term's banked days stay claimable after it ends.
- Claim body `{}` (every vault) or `{ "kind": "falcon" | "royal" }`. Answer `{ "data": { "claimed": [{ "kind", "claims", "rg" }], "totalRg", "balances": { "rc", "rg" }, "vaults": [...] } }`. Nothing ready → 409 `nothing_to_claim`. Show the server's numbers; never add on the client.

## 4. `GET /iap/subscription-card` and `POST /iap/subscription-card/dismiss` (LOB-06a / 06b)
`{ "data": { "show": "boolean", "kind": "vaults|vip|null", "products": [Product] } }` — call on each lobby entry after a match. The server applies: from Match 20, after a win only, at most once per 7 days (the same post-win lobby keeps the card), alternating Vaults / VIP, members see only the other, members of both none. ✕ = dismiss → 14 days quiet (`{ "data": { "dismissedUntil": "ISO" } }`). LOB-06a shows each vault's `totalRg` per week / month and the store price (no per-day price, GDD Subscriptions #12).

## 5. Other changes
- `GET /iap/packs`: `vip` is now real; VIP members see `vipBonusRg` (+10 %) per pack; the receipt Inbox message carries `vip_bonus_rg` (0 = hide the line).
- `GET /inventory/user/loadout`: `vipActive` is now real (NFR-023 / TTL-050 greyed + VIP tag when false; equip → 403 `VIP_REQUIRED`).
- Plate auctions: the 2-hour VIP window now opens to members.
- Inbox: `receipt` / `subscription` (NT-030: `item_name`, `receipt_no`, `price`), `subscription_renewal` / `vault`|`vip` (NT-005: `sku_name`, `term`, `receipt_no`), `subscription_lapse` (NT-005: `sku_name`, `end_date`, `lapse_effect`), `member_car` (NT-019: `car_name`, `kit_count`, deep link `sultanx://garage/car/{assetId}`), vault refund = `refund` / `rg_pack(_negative)` with `pack_name` = the vault name (NT-039).
- Member car: `CAR-M01` (car_skin 801, Legendary, source `vip`, Dune Beast body MDL-004, placeholder, no art yet) + kit `CAR-M01-K1…K6` (asset ids 7011–7016).
- Stored VIP values are `vip` (Server & Backend #13); `circle` / `sultans_circle` read as aliases for one release. Support SLA label `circle` → `vip`.

## Unity checklist
- [ ] Billing: subscriptions through the same billing seam as RG packs (fake store in the editor); never consume a subscription.
- [ ] STO-21 / STO-22 / guest gates from §1; prices from the billing SDK; Manage → the Play subscriptions page.
- [ ] LOB-05 pill + claim popup from §3; LOB-06 card from §4; LOB-01k crown from `vip.active`.
- [ ] Restore: re-send unfinished subscription purchases to §2 at launch.
- [ ] RG chip refresh after a claim / purchase from the server balance.
