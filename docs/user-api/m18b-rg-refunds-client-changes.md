# M18b · Royal Gold refunds, receipts: client changes

Backend branch `gdd-build`. Source: Ashish's decision 2026-11-23 (`docs/decisions/Decision_Ashish_RG_Refunds_2026-11-23.md`
in the workspace docs; the GDD lines are not written yet). No route or field is renamed; one error code is new and RG
balances can now be negative.

Rules:

- A refunded RG pack takes its **full** RG back, also when it was spent. The RG balance **can go negative**. Items
  already bought stay.
- While RG is below zero, **every RG spend is refused** with `RG_NEGATIVE` (Store, rentals, Battle Pass, Plates, Rename
  Cards, Event Sets, auction bids). RC is not affected.
- The next RG pack fills the gap first (a normal credit: `-250 + 1,200 = 950`).
- 2 or more refunds in 90 days flag the account for human review (server only; nothing changes for the player).
- RG is bought only; RC is never credited by a purchase or a refund. The client never sends amounts.

## 1. Negative RG balances

Every RG balance the server sends may be below zero: `GET /wallet/balances` (`totalRg`), the `balances.rg` of purchase
responses, `rg_balance` of the M24 event detail, the Battle Pass view. Show it as is, with the minus sign and thousands
separators (`-1,250`); never clamp it to 0 and never compute it on the client.

## 2. New error `RG_NEGATIVE` (400)

```json
{ "code": "string", "message": "string", "balance": "number" }
```

```json
{
  "code": "RG_NEGATIVE",
  "message": "Your Royal Gold balance is below zero. Your next Royal Gold purchase covers this first.",
  "balance": -250
}
```

Returned instead of `insufficient_rg` when the RG balance is below zero, by: `POST /store/purchase` (currency `RG`),
`POST /store/rentals`, `POST /battle-pass/premium`, `POST /battle-pass/premium-plus`, `POST /battle-pass/catch-up`,
`POST /plates/buy` (currency `RG`), `POST /rename-cards/purchase`, the Event Set buy (`POST /live-events/:id/set/buy`),
`POST /plate-auction/:id/place-bid`. Nothing is charged. Client: the "Not enough Royal Gold" popup style with the
negative-balance message and a "Get Royal Gold" button (STO-14). RC purchases are unchanged.

## 3. Inbox

Refund (`type: refund`, `template: rg_pack` or `rg_pack_negative`; NT-039 since BF12, see `bf12-price-changed-client-changes.md`), title and body rendered by the server:

| Variant | Title | Body |
|---|---|---|
| `rg_pack` (balance ≥ 0) | Purchase refunded | {store} refunded your {pack_name}. {rg_amount} RG has been removed from your balance. |
| `rg_pack_negative` | Purchase refunded | … + "Your balance is now {balance_rg} RG. Your next Royal Gold purchase covers this first." |

Refund `vars`: `store`, `pack_name` (`{ en, ar }`), `rg_amount`, `balance_rg`, `order_id`. Before M18b the refund vars
were `pack_name`, `rg`.

Receipt (`type: receipt`, `template: rg_pack`, NT-030): the copy text is unchanged (no GDD line yet); `vars` now carry
Ashish's receipt variables:

| Var | Meaning |
|---|---|
| `pack_name` | `{ en, ar }` pack store name |
| `rg_amount` | RG credited, incl. the VIP bonus (`"1,200"`) |
| `bonus_rg` | Since BF12 (GDD 2026-11-25): the pack's own Bonus RG; the VIP bonus moved to `vip_bonus_rg` (see `bf12-price-changed-client-changes.md`) |
| `price` | What the buyer paid, local currency as the store shows it (`"$9.99"`, `"SAR 37.99"`); `null` when the store does not say |
| `store` | `Google Play` (`App Store` when iOS ships) |
| `order_id` | Store order id (`GPA.…`); `null` if missing |
| `date` | Purchase time, ISO 8601 UTC: show it in the device's local time |
| `balance_rg` | RG balance right after the purchase (`"-150"` if a refund left it negative) |

RG amounts in `vars` are strings with Western digits and thousands separators.

## 4. Staff only

`GET /iap/admin/review-flags?limit=&page=` (Support + Admin, read only): Captains flagged for review. No admin screen
yet (not in the GDD).

```json
{
  "data": [
    {
      "userId": "string",
      "playerId": "string | null",
      "status": "string",
      "reason": "string",
      "refunds90d": "number",
      "purchaseIds": ["string"],
      "flaggedAt": "string",
      "lastRefundAt": "string"
    }
  ],
  "total": "number"
}
```

## Unity checklist
- [ ] RG chip, Store and every RG balance show negative values (`-1,250`); no clamp to 0.
- [ ] `RG_NEGATIVE` → the "Not enough Royal Gold" popup style with the negative-balance message + "Get Royal Gold" (STO-14).
- [ ] "How Royal Gold works" adds "Royal Gold has no cash value and can't be exchanged or transferred. Terms of Service";
  the link opens the Legal reader (SET-15b) at the Virtual Currency section.
- [ ] Inbox refund / receipt detail rows read the new var names (`pack_name`, `rg_amount`, `order_id`).
