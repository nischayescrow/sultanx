# M26c · Live item catalog + ADM-15 Defaults: client changes

GDD 2026-11-26: Store Catalog #11 / #12, Lobby Config #11 / #31, Server & Backend #11, Garage System › Starter Loadout, UI Screen List ADM-15 / 15b / 15c, STO-11b (Ashish §38 / §42 for the Defaults).

## What changed on the server

- The item catalog is **live**: the GDD seed (`catalog.items.json`) plus what Live Ops changes in admin (ADM-15 / 15b), stored in `catalog_items`. Every server process sees a change at once (Redis `catalog:changed`, and a one-minute fallback).
- Lifecycle **Draft · Scheduled · Live · Archived** (never deleted):
  - **Draft** items are never served (`GET /catalog`, `GET /catalog/item/:code` → 404) and never sold.
  - **Scheduled** items are sold from their date (or the drop that lists them).
  - **Archived** items leave the store but stay in the catalog: owners keep them (never taken back).
- A price change on a **Live** item applies only after Bilkesh's sign-off (ADM-15c). When it applies, the store card's `priceVersionRc` / `priceVersionRg` change, so an open STO-11 gets **409 `PRICE_CHANGED`** and shows **STO-11b** (BF12; no new client work).
- Owned items are never repriced or taken back: no inventory or wallet is touched by a catalog change.
- **ADM-15 › Defaults:** the `starter` config is now `default_photo` / `default_frame` (was `blank_photo` / `blank_frame`; old payloads are read with the new names). Defaults = the final art **`profile_100`** (Profile_100, 512²) and **`frame_01`** (Frame_01, 236²). The read shapes the client parses do **not** change: `blank_art { photo, photo_frame }` (profile, friend cards, match cards, leaderboards) and `blankArt { photo, photoFrame }` (Garage loadout) still carry art keys.

## `GET /catalog` and `GET /catalog/item/:code`: 3 new fields per item

Schema (added fields only):

```json
{ "lifecycle": "string", "releaseAt": "string | null", "art": "string | null" }
```

Example:

```json
{ "itemCode": "RIM-003", "priceRc": 2500, "priceRg": 250, "sellable": true, "lifecycle": "live", "releaseAt": null, "art": null }
```

- `lifecycle`: `scheduled` / `live` / `archived` (GDD seed items: `live`; drafts are never in the list).
- `releaseAt`: a date release set in admin (ISO), else `null` (the drop calendar decides).
- `art`: an art key Live Ops gave a new item in ADM-15b, else `null` (the item's asset id art, as today).

## Unity checklist

- [ ] Ship the Defaults art under the BlankArt resources with the new keys: `BlankArt/profile_100` (= `Graphics/FinalUI/Profile/Avatar/Profile_100.png`, 512²) and `BlankArt/frame_01` (= `Frame 01.png`, 236²); keep `grey_photo` / `plain_frame` for old configs.
- [ ] `CaptainArt` defaults (used when no config arrives) = `profile_100` / `frame_01`.
- [ ] `SxCatalog` may ignore the new fields; an `archived` item still resolves for owned items (name, art).
- [ ] STO-11b: nothing new (the price version already covers a live price change).
