# M18 · Payments: RG packs through Google Play: client changes

Backend branch `gdd-build`. New routes only; nothing existing changes. Bundles and the Starter Pack are paused for launch
(Discount Engine #5); subscriptions (Vaults, VIP) are M19.

Rules (Currency System › RG Packs; Store Design #4; Authentication; Analytics #3):

- RG is bought only; RC is never bought. A purchase never credits RC (the ledger refuses it: SEV-1).
- The server validates every receipt and grants the RG. **The client never grants, never sends an amount or a price**,
  and only finishes a purchase after the server answered.
- Guests must link an account before buying (`accountLinked`, M02).
- Card = pack name + bonus % + RG amount + the **store-localised price from the billing SDK**. RG per $ is never shown;
  the server does not send USD.

## 1. `GET /iap/packs` (STO-14)

Bearer token. The pack ladder from live-ops config `iap`.

| Key | Type | Meaning |
|---|---|---|
| `store` | string | `google_play` |
| `accountLinked` | boolean | `false` → STO-14b: buy buttons off, "Link your account to buy" (opens the M02 link flow). |
| `vip` | boolean | Sultan's VIP Circle member (M19; always `false` until then) → STO-14e. |
| `vipBonusPct` | number | 10 (shown as the '+10% VIP' badge for members). |
| `obfuscatedAccountId` | string \| null | Pass to Google Play Billing (`SetObfuscatedAccountId`); `null` for guests. |
| `packs[].id` | string | `handful` … `treasury` |
| `packs[].name` | string | Handful · Pouch · Sack · Chest · Hoard · Treasury |
| `packs[].productId` | string | Play product id (consumable): `rg_099`, `rg_499`, `rg_999`, `rg_1999`, `rg_4999`, `rg_9999` |
| `packs[].rg` | number | RG of the pack (largest element on the card) |
| `packs[].bonusPct` | number | 0 → chip 'Base', else '+N%' |
| `packs[].flag` | string \| null | `popular` (Sack) · `best_value` (Treasury) |
| `packs[].vipBonusRg` | number | Extra RG for members (card shows `rg + vipBonusRg`); 0 otherwise |

Schema:

```json
{
  "data": {
    "store": "string",
    "accountLinked": "boolean",
    "vip": "boolean",
    "vipBonusPct": "number",
    "obfuscatedAccountId": "string | null",
    "packs": [
      {
        "id": "string",
        "name": "string",
        "productId": "string",
        "rg": "number",
        "bonusPct": "number",
        "flag": "string | null",
        "vipBonusRg": "number"
      }
    ]
  }
}
```

Example (linked Captain, not VIP; 2 of 6 packs shown):

```json
{
  "data": {
    "store": "google_play",
    "accountLinked": true,
    "vip": false,
    "vipBonusPct": 10,
    "obfuscatedAccountId": "9f2c…64 hex…",
    "packs": [
      { "id": "handful", "name": "Handful", "productId": "rg_099", "rg": 100, "bonusPct": 0, "flag": null, "vipBonusRg": 0 },
      { "id": "sack", "name": "Sack", "productId": "rg_999", "rg": 1200, "bonusPct": 19, "flag": "popular", "vipBonusRg": 0 }
    ]
  }
}
```

## 2. `POST /iap/google/verify` (buy → server confirm → finish)

Bearer token. Body (nothing else is accepted; an extra field is a 400):

```json
{ "productId": "rg_999", "purchaseToken": "<Google Play purchase token>" }
```

Flow with Unity IAP (Google Play Billing):

1. Buy: `InitiatePurchase(productId)` (billing account id = `obfuscatedAccountId`). STO-14c spinning coin.
2. `ProcessPurchase` → return **Pending** (never Complete), send the token here.
3. `200` → `ConfirmPendingPurchase` (finish / consume), STO-14d reward popup with `rgGranted` and `balances.rg`; the RG
   chip flashes.
4. On the next launch Unity re-delivers any purchase that was not finished: send it here again. A token that was
   already granted answers `200` with `replayed: true` and grants nothing; then finish it.

Response:

```json
{
  "data": {
    "purchaseId": "string",
    "productId": "string",
    "packId": "string",
    "status": "string",
    "rg": "number",
    "vipBonusRg": "number",
    "rgGranted": "number",
    "balances": { "rc": "number", "rg": "number" },
    "replayed": "boolean"
  }
}
```

```json
{
  "data": {
    "purchaseId": "6b01679257e0ceff8d905f98",
    "productId": "rg_999",
    "packId": "sack",
    "status": "granted",
    "rg": 1200,
    "vipBonusRg": 0,
    "rgGranted": 1200,
    "balances": { "rc": 340, "rg": 1200 },
    "replayed": false
  }
}
```

`status` is `granted`, or `refunded` for a token refunded since (replay; finish it, show nothing).

### Errors (`{ code, message }`)

| HTTP | `code` | Client |
|---|---|---|
| 403 | `guest_must_link` | Keep pending; STO-14b link prompt. |
| 409 | `purchase_pending` | Payment not done yet (e.g. cash): keep pending, toast "Payment pending"; Unity re-delivers it when paid. |
| 409 | `verify_busy` | Same token being checked: retry in a few seconds. |
| 409 | `token_used` | Already granted to another account on this device: finish it, show the failure state. |
| 400 | `purchase_invalid` / `unknown_product` / `test_purchase_refused` / `account_mismatch` | Not granted: show the failure state and **do not finish it** (never finish a purchase the server did not grant; Play refunds an unacknowledged purchase after 3 days). |
| 503 | `iap_not_configured` / `store_unavailable` | Keep pending, retry later. |
| 500 | `grant_failed` | Keep pending, retry (the next call finishes the grant once). |
| network / timeout | — | Keep pending, retry. |

## 3. Refunds (server only)

A refunded or charged-back pack (Play RTDN push `POST /iap/google/rtdn`, plus a daily voided-purchases job) takes the RG
back and writes an Inbox message of type `refund` (NT-018, kept for the life of the account). The client only refreshes
balances / the Inbox as usual. **M18b:** the full RG is taken back, so the balance can go negative, and RG spends answer
`RG_NEGATIVE` until the next pack fills it: see `m18b-rg-refunds-client-changes.md`.

## 4. Inbox

- Grant → `receipt` / `rg_pack` (NT-030) "Royal Gold pack credited".
- Refund → `refund` / `rg_pack` (NT-018). M18b: Ashish's copy and vars, receipt vars too (`m18b-rg-refunds-client-changes.md` §3).

## 5. Dev only

- `IAP_VALIDATOR=fake` + `NODE_ENV=development` (local server only; refused anywhere else: the server does not start).
  Fake tokens: `fake.<productId>.<id>` (purchased), `fake-pending.…`, `fake-cancelled.…`, `fake-test.…`. In the
  editor, Unity's fake store purchase is sent as `fake.<productId>.<transactionId>`.
- Not set up yet: Play Console merchant account, service account (`GOOGLE_PLAY_PACKAGE_NAME`,
  `GOOGLE_PLAY_SERVICE_ACCOUNT`), RTDN Pub/Sub (`IAP_RTDN_AUDIENCE`, `IAP_RTDN_SERVICE_ACCOUNT_EMAIL`). Until then the
  real validator answers 503 `iap_not_configured` and `/iap/google/rtdn` is 404.

## Unity checklist
- [ ] Unity IAP (Google Play Billing) with consumables `rg_099` … `rg_9999` from `GET /iap/packs`; price label = the SDK's localised price string.
- [ ] Set `obfuscatedAccountId` on the billing flow.
- [ ] `ProcessPurchase` returns Pending; `ConfirmPendingPurchase` only after `200` from `/iap/google/verify` (or `409 token_used`).
- [ ] Unfinished purchases from earlier sessions are sent to verify on init (restore path).
- [ ] STO-14b for `accountLinked: false` (buttons off, link prompt); STO-14c spinner while buying; STO-14d popup + chip flash; STO-14e '+10% VIP' when `vip`.
- [ ] Error table above; never grant or change balances on the client.
- [ ] RG chip "+" on every screen opens STO-14; Store rail "Royal Gold" opens STO-14.
- [ ] Register new screens in `SxScreenCatalog.asset`.
