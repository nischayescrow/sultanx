# BF13 Wishlist "days away" from the Captain's own income (ECO-04): client changes

Backend branch `Update-Back-as-per-GDD` (commits `77fa7a8`, `45913f8`). No routes or request fields changed. Two response changes:

- the existing field `income.basis` can now hold a second value, `"own"`, and every `per_day` / `eta_days` number can now differ from Captain to Captain;
- `GET /store/wishlist/notice` gains one key, `data.basis` (BF13 Q2, `45913f8`).

A client built for M22 keeps working, but it will show "typical income" wording for Captains whose number now comes from their own income.

Rules: Tycoon Economy #9 (GDD 2026-11-24), Maulik §54 (replaces §47's fixed rate), Ashish BF13 Q2 (2026-11-25: fallback rule and "typical income" copy), ADM-42 (Regular Captain rate, default 320).

## 1. The rate the server uses

| Case | `per_day` | `basis` |
|---|---|---|
| Account is 7 or more Riyadh days old and earned at least 7 RC over the last 7 full days | floor(income RC of the last 7 full Riyadh days ÷ 7) | `"own"` |
| Account is under 7 days old | `economy.regular_rc_per_day` (live ops; 320 when unset) | `"regular"` |
| Account is 7+ days old but earned under 7 RC in those 7 days | `economy.regular_rc_per_day` | `"regular"` |

- "Income RC" is RC credited from the ECO-04a income sources only: race income, contracts, daily bonus, live events, challenge prizes, milestone rewards and tournament prizes. Admin credits, refunds and anything else don't count. Today (still in progress) is not included.
- `eta_days` = ceil(RC still needed ÷ `per_day`), and it's still 0 when the item is ready and null when the item is resting or sold for RG only.
- The server computes everything. The client never computes `per_day` or `eta_days`.

## 2. Unity client

### 2.1 `GET /store/wishlist` (Bearer)

Unchanged shape. `income.basis` is now `"own"` or `"regular"`.

Schema:

```json
{
  "data": [
    {
      "itemCode": "string",
      "priceRc": "number | null",
      "wish": {
        "state": "string",
        "have": "number",
        "price": "number | null",
        "to_go": "number",
        "eta_days": "number | null"
      }
    }
  ],
  "income": { "per_day": "number", "basis": "string" },
  "balance": { "rc": "number" }
}
```

The other card fields (`name`, `rarity`, `priceRg`, `priceVersionRc`, `tag` and the rest) are as before and are left out above.

Example (Captain with 2,800 RC earned over the last 7 full days):

```json
{
  "data": [
    {
      "itemCode": "RIM-014",
      "priceRc": 2500,
      "wish": {
        "state": "away",
        "have": 1300,
        "price": 2500,
        "to_go": 1200,
        "eta_days": 3
      }
    }
  ],
  "income": { "per_day": 400, "basis": "own" },
  "balance": { "rc": 1300 }
}
```

The same Captain on day 3 of their account would get `"income": { "per_day": 320, "basis": "regular" }` and `"eta_days": 4`.

### 2.2 `GET /store/item/:code` (Bearer)

Unchanged shape. `data.wish` is still null unless the item is on the Wishlist and not owned. When it's set, `data.wish.income.basis` is now `"own"` or `"regular"`.

Schema (only `wish` shown):

```json
{
  "data": {
    "wish": {
      "state": "string",
      "have": "number",
      "price": "number | null",
      "to_go": "number",
      "eta_days": "number | null",
      "income": { "per_day": "number", "basis": "string" }
    }
  }
}
```

Example:

```json
{
  "data": {
    "wish": {
      "state": "away",
      "have": 1300,
      "price": 2500,
      "to_go": 1200,
      "eta_days": 3,
      "income": { "per_day": 400, "basis": "own" }
    }
  }
}
```

### 2.3 `GET /store/wishlist/notice` (Bearer)

New key `data.basis` (`"own"` or `"regular"`): the rate `data.eta_days` was worked out with. `data.eta_days` now uses the same per-Captain rate as the Wishlist, so it can be lower or higher than before for the same item and balance. `data` is still null when there is no live card. On a `"sale"` card `eta_days` is always 0 and `basis` is still sent (ignore it there: the sale card has no days line).

Schema:

```json
{
  "data": {
    "kind": "string",
    "item_code": "string",
    "item_name": "string",
    "asset_type": "string | null",
    "asset_id": "number | null",
    "rarity": "string | null",
    "price_rc": "number | null",
    "price_rg": "number | null",
    "have": "number",
    "price": "number",
    "was": "number | null",
    "pct": "number | null",
    "progress": "number",
    "eta_days": "number",
    "basis": "string",
    "expires_at": "string"
  }
}
```

`kind` is `"afford"`, `"stock"` or `"sale"`, as before.

Example (Captain on day 3 of their account, item not yet affordable):

```json
{
  "data": {
    "kind": "stock",
    "item_code": "RIM-014",
    "item_name": "Desert Spoke Rims",
    "asset_type": "rim",
    "asset_id": 14,
    "rarity": "rare",
    "price_rc": 2500,
    "price_rg": null,
    "have": 1300,
    "price": 2500,
    "was": null,
    "pct": null,
    "progress": 52,
    "eta_days": 4,
    "basis": "regular",
    "expires_at": "2026-11-28T16:30:00.000Z"
  }
}
```

### 2.4 Copy

Pick the wording from `basis`, never from the number. Same rule on the Wishlist (ECO-04), the item detail wishbox and the notice card (ECO-05f):

| `basis` | Line | Screen reference |
|---|---|---|
| `"own"` | "About N days away at your income" | ECO-04a "Your income" |
| `"regular"` | "About N days away at a typical income" | ECO-04c "Typical income" |

`"regular"` covers both an account under 7 days old and an account that earned nothing (under 7 RC) over the last 7 full days (Ashish BF13 Q2). The server doesn't send the copy itself. Treat any other `basis` value as `"regular"`.

### 2.5 Unity checklist

- [ ] Read `income.basis` on `GET /store/wishlist` and `data.wish.income.basis` on `GET /store/item/:code`; handle `"own"` as well as `"regular"`.
- [ ] Read the new `data.basis` on `GET /store/wishlist/notice` and word the ECO-05f days line by it (ignore it on `"sale"` cards).
- [ ] Use "at your income" for `"own"` and "at a typical income" for `"regular"` everywhere (section 2.4); treat unknown values as `"regular"`.
- [ ] Show `per_day` and `eta_days` exactly as sent; don't compute or cache them on the client (they change daily and differ per Captain).
- [ ] Don't assume `per_day` is 320 or the same for every Captain anywhere in the UI.
