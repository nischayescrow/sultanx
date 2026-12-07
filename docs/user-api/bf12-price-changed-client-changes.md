# BF12 · STO-11b "Price changed" + NT-039 refund note: client changes

Backend branch `gdd-build`. Sources: GDD 2026-11-24 / 2026-11-25, Store Catalog #12 (STO-11b), Notifications NT-039
(Catalog, Triggers, Copy) + Rule 19, Currency System #6–7 + RG Packs › Bonus RG. Nothing is renamed or removed; new
fields are additive and optional. One receipt variable changes meaning (`bonus_rg`, section 5).

Rules:

- If the price changes between opening an item and buying it, the Store shows STO-11b "Price changed to {new}. Buy
  now?" with Confirm / Cancel. The player is never charged a price they did not see.
- The client never sends a price. It sends back the **price version** it showed; the server compares it with its price
  now.

## 1. `priceVersionRc` / `priceVersionRg` on every store card

Every store card (front, drop, showroom, catalog, souk, stickers, wishlist, Earned, `GET /store/item/:code` → `card`)
carries the version of each price. `null` = not sold in that currency (and on Archive cards, which have no price).

```json
{
  "priceRc": "number|null",
  "priceRg": "number|null",
  "priceVersionRc": "string|null",
  "priceVersionRg": "string|null"
}
```

```json
{
  "priceRc": null,
  "priceRg": 2000,
  "priceVersionRc": null,
  "priceVersionRg": "9f1c2a7d4b6e0a13"
}
```

The version is opaque (16 hex characters). Keep it with the price you show; never build or change it on the client.

## 2. `POST /store/quote` and `POST /store/purchase`: optional `priceVersion`

Send the version of the price on screen (the card / item read, then the quote's own `priceVersion`):

```json
{ "itemCode": "string", "currency": "string", "priceVersion": "string" }
```

```json
{ "itemCode": "UGL-005", "currency": "RG", "priceVersion": "9f1c2a7d4b6e0a13" }
```

The quote answer adds `priceVersion` (the version of its `price`). The purchase body is the M17 body plus
`priceVersion` (`itemCode`, `currency`, `idempotencyKey`, optional `quoteId`, optional `priceVersion`). Without a
`priceVersion` the server behaves as before (older builds).

## 3. New 409 `PRICE_CHANGED` payload

When the price now is not the one the version stands for (or the quote's price moved), the quote / purchase is refused,
**nothing is charged and no order is written**:

```json
{
  "code": "string",
  "message": "string",
  "itemCode": "string",
  "currency": "string",
  "price": "number",
  "listPrice": "number",
  "priceVersion": "string"
}
```

```json
{
  "code": "PRICE_CHANGED",
  "message": "The price changed",
  "itemCode": "UGL-005",
  "currency": "RG",
  "price": 1400,
  "listPrice": 2000,
  "priceVersion": "0be47c19aa52d6f3"
}
```

- Show STO-11b "Price changed to {price}. Buy now?" (`price` in `currency`; `listPrice` is the struck price when lower).
- **Confirm**: `POST /store/purchase` again with the **same idempotency key** (the refused attempt wrote nothing), no
  `quoteId`, and `priceVersion` from this answer. It buys once at the new price; a retry with the same key returns the
  first order (`replay: true`) and charges nothing.
- **Cancel**: back to the item (STO-05 / STO-10), refreshed from the server.
- A second `PRICE_CHANGED` on Confirm shows STO-11b again with the newer price.

## 4. NT-039 refund note (`type: "refund"`)

Inbox rows of type `refund` (RG pack refunded on the store) now carry the NT-039 catalog values. Type, template
variants (`rg_pack`, `rg_pack_negative`) and variables are unchanged; rows written before keep their stored values.

| Field       | Before (M18b)     | Now (NT-039)           |
| ----------- | ----------------- | ---------------------- |
| `nt`        | `NT-018`          | `NT-039`               |
| `category`  | `system`          | `system`               |
| `retention` | `life`            | `life` (moves RG, R19) |
| `deeplink`  | `sultanx://inbox` | `sultanx://store/rg`   |

Copy (unchanged): "{store} refunded your {pack_name}. {rg_amount} RG has been removed from your balance." + below 0:
"Your balance is now {balance_rg} RG. Your next Royal Gold purchase covers this first." CTA "View balance" → Store ›
Royal Gold. Inbox only (no push).

## 5. Receipt variables (Currency System #7, GDD 2026-11-25)

The `receipt` / `rg_pack` row carries nine variables. **`bonus_rg` changed meaning** and **`vip_bonus_rg` is new**:

| Var            | Meaning                                                                                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pack_name`    | `{ en, ar }` pack store name                                                                                                                                                            |
| `rg_amount`    | Total RG received, both bonuses included (`"1,200"`; a VIP Sack `"1,320"`)                                                                                                              |
| `bonus_rg`     | The pack's own Bonus RG (RG Packs: Handful 0, Pouch 46, Sack 191, Chest 581, Hoard 1,951, Treasury 4,901); part of the pack's RG, from the `iap` config. Was the VIP bonus before BF12. |
| `vip_bonus_rg` | Sultan's VIP Circle +10 % RG on packs; `"0"` when not VIP (always `"0"` until M19): hide that line                                                                                      |
| `price`        | Local, as the store shows it; `null` when Google Play does not say                                                                                                                      |
| `store`        | `Google Play`                                                                                                                                                                           |
| `order_id`     | Store order id; `null` if missing                                                                                                                                                       |
| `date`         | UTC ISO instant: show it in the device's local time                                                                                                                                     |
| `balance_rg`   | RG balance after the purchase                                                                                                                                                           |

Display only: the RG credited is unchanged (pack RG + VIP bonus). A purchase never credits RC.

`iap` config (admin): each pack may carry `bonus_rg` (integer, below the pack's `rg`); a config saved without it uses the
GDD value for that pack id.

## Unity checklist

- [ ] Store cards / item detail: keep `priceVersionRc` / `priceVersionRg` with the shown price.
- [ ] Buy → quote and purchase send the shown `priceVersion`; never a price.
- [ ] 409 `PRICE_CHANGED` → STO-11b "Price changed to {new}. Buy now?" (Confirm / Cancel); Confirm re-sends the purchase
      with the same key and the new `priceVersion`; Cancel returns to the item.
- [ ] Inbox `refund`: CTA "View balance" → Store › Royal Gold; `sultanx://store/rg` routes there too.
- [ ] Receipt `date`: shown in local time.
- [ ] Receipt `vip_bonus_rg`: hide the line when `"0"`; `bonus_rg` is the pack's own bonus, not the VIP bonus.
