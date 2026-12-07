# M23 Battle Pass Premium Plus (PRG-08d): client changes

Backend branch `Update-Back-as-per-GDD` (commits `a118825` Premium Plus, `5a10dd7` purchase payout). Additive only: no field removed or renamed. The shipped client keeps working; it just never shows the Premium Plus card until it reads the new field.

Rules: Battle Pass S1 Rules #5a, #5b, #12, #13, #23; Discount Engine #5 (Premium Plus is never discounted); Maulik hand-off §30 (one purchase, rewards paid right after).

## 1. What Premium Plus is

Premium + 10 tiers in one purchase for **1,450 RG** (bought separately: 1,200 + 500 = 1,700, so "Save 250 RG"). Price and tier count are live-ops config on each pass (`battle_passes` → `prices.premium_plus`), so always read them from the server, never hard-code them.

Offered only while:

- Premium is **not** owned, and
- the Captain's tier is at most `50 − tiers` (tier ≤ 40 with the default 10 tiers), and
- the pass is open (active month or its 7-day grace week; same price in grace week).

## 2. `GET /battle-pass/state` (and every purchase / claim response)

`active.prices` and `grace.prices` gain `premium_plus`: the offer, or `null` when it is not offered (Premium owned, tier above the limit, or the pass is closed). Show the PRG-08d card beside Premium only when it is not `null`.

Schema:

```json
{
  "prices": {
    "premium_rg": "number",
    "catch_up": [{ "id": "string", "tiers": "number", "rg": "number" }],
    "premium_plus": {
      "rg": "number",
      "tiers": "number",
      "separate_rg": "number",
      "save_rg": "number"
    }
  }
}
```

`premium_plus` is `null` when not offered.

Example:

```json
{
  "prices": {
    "premium_rg": 1200,
    "catch_up": [
      { "id": "1", "tiers": 1, "rg": 60 },
      { "id": "5", "tiers": 5, "rg": 275 },
      { "id": "10", "tiers": 10, "rg": 500 },
      { "id": "rest", "tiers": 38, "rg": 1900 }
    ],
    "premium_plus": { "rg": 1450, "tiers": 10, "separate_rg": 1700, "save_rg": 250 }
  }
}
```

| Field | Meaning |
|---|---|
| `rg` | Price to charge and show (1,450). |
| `tiers` | Bonus tiers included (10). |
| `separate_rg` | Premium + the same tiers bought separately: the struck-through price (1,700). |
| `save_rg` | `separate_rg − rg`, never below 0: the "Save 250 RG" badge. |

## 3. `POST /battle-pass/premium-plus` (Bearer)

New route. Same body as `POST /battle-pass/premium`; unknown fields → 400.

```json
{ "passId": "string", "idempotencyKey": "string" }
```

```json
{ "passId": "BP1", "idempotencyKey": "6f1c2a8e-3b7d-4e2a-9c1f-0a5d7e9b4c21" }
```

- `passId`: the `id` of `active` or `grace` from the view.
- `idempotencyKey`: 8–80 characters `[A-Za-z0-9:_-]`. Make a **new** key per purchase attempt and reuse it only for retries of that same attempt (network error, timeout). A retry with the same key never charges twice.

Price and tiers come from the server config; the client never sends them.

**Response 200:** the full battle pass view, the same body as `GET /battle-pass/state` (no `{ data }` wrapper, same as `POST /battle-pass/premium`). After a successful buy:

- `me.premium` is `true`, `me.tier` has gone up by `tiers` and `me.tiers_bought` by `tiers`;
- `prices.premium_plus` is now `null`;
- the rewards the purchase pays are already granted (see §4).

**Errors** (body `{ "code": "...", "message": "..." }`):

| Status | `code` | Client action |
|---|---|---|
| 400 | `premium_owned` | Premium already unlocked: refresh the view, hide the card. |
| 400 | `premium_plus_unavailable` | Tier above the limit (the tier moved since the view): refresh, hide the card. |
| 400 | `insufficient_rg` | PRG-08b: not enough RG, route to the RG store. |
| 403 | `guest_must_link` | PRG-08c: link the account first (`account_linked` is `false` in the view). |
| 404 | `pass_not_found` | Unknown `passId`: refresh the view. |
| 410 | `pass_closed` | The pass ended (grace week over): refresh the view. |
| 409 | `purchase_conflict` | The pass changed during the buy; nothing was charged. Refresh and let the Captain try again. |
| 409 | `IDEMPOTENCY_KEY_REUSED` | The key was already used for another purchase (a store item or another Battle Pass buy). Make a new key. |
| 409 | `PURCHASE_PENDING` | The first request with this key is still running. Wait, then retry with the same key. |
| 409 | `PURCHASE_REFUNDED` | This attempt failed and the RG was given back. Refresh and buy again with a **new** key. |

Since M17 (`gdd-build` `9c328f9`), Premium, Premium Plus and catch-up spend RG through the store purchase pipeline. The 503 `purchase_unavailable` answer is gone.

## 4. Rewards paid by the purchase (round 10, Maulik hand-off §31)

Premium and Premium Plus now pay their rewards in the purchase request itself; there is no claim step for them. Captain at tier `T` before the purchase:

| Purchase | Premium track | Free track | Catch-up |
|---|---|---|---|
| Premium (`POST /battle-pass/premium`) | Tiers 1…`T` paid at once | Unchanged (unclaimed free tiers stay claimable) | n/a |
| Premium Plus | Tiers 1…`T + tiers` paid at once | Only the added tiers `T+1`…`T + tiers` paid; free tiers ≤ `T` not yet claimed stay claimable | n/a |
| Catch-up (`POST /battle-pass/catch-up`) | Unchanged: claim as before | Unchanged: claim as before | Pays nothing at once |

Tiers reached later in play keep the normal claim flow (`claim` / `claim-all`).

Example: tier 17, free tiers 1–17 not claimed, buys Premium Plus → premium 1–27 and free 18–27 are paid; free 1–17 stay in `me.claimable_free`.

After a Premium or Premium Plus buy:

- don't show claim buttons for the paid tiers: they are already in `me.claimed_free` / `me.claimed_premium`;
- play the reward reveal from the tiers that are new in `me.claimed_free` / `me.claimed_premium` (view before vs after the purchase), not from a claim response;
- free tiers that are still in `me.claimable_free` keep their claim buttons.

If a grant fails on the server, the purchase still succeeds and the server finishes the payout later: on a retry with the same `idempotencyKey`, on the next `GET /battle-pass/state`, or by a sweep every 5 minutes. Until then those tiers show in `me.claimable_*` like any reached reward, and a claim tap pays them too (same exactly-once key, never twice). The client does nothing special: refresh the view as usual.

## 5. Analytics (server side, no client change)

`bp_event` with `action: "premium_buy"` (or `"grace_buy"` in grace week), `pack: "plus10_1450"` for Premium Plus (empty for plain Premium), `tier` = the tier after the bonus tiers.

## Unity checklist

- [ ] Parse `prices.premium_plus` (nullable) on `active` and `grace`.
- [ ] PRG-08d card beside Premium only when `premium_plus` is not `null`: price `rg`, struck `separate_rg`, "Save `save_rg` RG", "+`tiers` tiers".
- [ ] Buy → `POST /battle-pass/premium-plus` with `passId` and a new `idempotencyKey`; reuse the key only for retries of the same attempt.
- [ ] Guest → PRG-08c link flow; `insufficient_rg` → PRG-08b.
- [ ] Handle `premium_owned`, `premium_plus_unavailable`, `pass_closed`, `purchase_conflict` by refreshing the view; `IDEMPOTENCY_KEY_REUSED` / `PURCHASE_REFUNDED` → new key; `PURCHASE_PENDING` → retry with the same key. Remove the "coming soon" (503) state.
- [ ] After a successful Premium **or** Premium Plus buy, show the reward reveal from the new tiers in `me.claimed_free` / `me.claimed_premium`; those rewards are already paid (no claim step). Premium now works this way too.
- [ ] Keep claim buttons for whatever is still in `me.claimable_free` / `me.claimable_premium` (older free tiers, tiers reached later in play).
