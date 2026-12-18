# M16 · Garage and loadout: client changes

GDD 2026-11-16 (Garage System #7–15 + Equip Slots, Car Instance & Kit #8–12, Decal System, Rim System #2, Number Plate Economy #1–5, Categories, Authentication #22–25, Store Catalog #5). Boards INV-01…04, INV-07 (canvas 5 · page 08b). Backend `gdd-build`. No migration: new fields are optional and read as empty.

Every equip is **instant and server-side** (no dialog or confirmation anywhere); the client only previews. There is **no buying in the Garage**: an unowned item is refused (`GARAGE_NOT_OWNED`); "how to get" opens the Store.

## 1. Loadout (new): `GET /inventory/user/loadout`
The selected car (the car raced in every Auto and Custom Room, Room R34), the identity slots, every owned car's accessories + decals + plate (+ its factory kit), the 5 sticker slots, and the VIP state. The race, Lobby and Profile read the selected car and its loadout here. A lapsed VIP Name Frame / Title reverts here first (Garage #8).

Schema:
```json
{
  "data": {
    "selectedCar": { "carSkinAssetId": "number|null", "carModelAssetId": "number|null" },
    "identity": { "character": "number|null", "photo": "number|null", "photoFrame": "number|null", "nameFrame": "number|null", "title": "number|null" },
    "cars": [{
      "carSkinAssetId": "number", "carModelAssetId": "number|null", "itemCode": "string|null",
      "rims": "number", "underglow": "number", "exhaust": "number", "trail": "number",
      "plateDeco": "number", "engine": "number", "horn": "number",
      "decals": [{ "zone": "string", "decalAssetId": "number", "x": "number", "y": "number", "scale": "number", "radius": "number", "angle": "number", "flipped": "boolean" }],
      "plate": { "assetId": "number", "isDefault": "boolean", "display": "string", "country": "string|null" },
      "kit": { "rims": "number", "underglow": "number", "exhaust": "number", "trail": "number", "plateDeco": "number", "engine": "number", "horn": "number", "decals": ["…same as decals"] }
    }],
    "stickers": { "owned": ["string"], "equipped": ["string|null"] },
    "vipActive": "boolean"
  }
}
```
Example:
```json
{ "data": {
  "selectedCar": { "carSkinAssetId": 0, "carModelAssetId": 0 },
  "identity": { "character": 0, "photo": null, "photoFrame": null, "nameFrame": 10, "title": 46 },
  "cars": [{ "carSkinAssetId": 0, "carModelAssetId": 0, "itemCode": "CAR-001",
    "rims": 3, "underglow": 2, "exhaust": -1, "trail": -1, "plateDeco": -1, "engine": -1, "horn": -1,
    "decals": [{ "zone": "sideL", "decalAssetId": 1, "x": 0.2, "y": 0.75, "scale": 1.4, "radius": 0, "angle": 0, "flipped": false }],
    "plate": { "assetId": 4235, "isDefault": true, "display": "4235", "country": "UAE" },
    "kit": { "rims": 5011, "underglow": 5012, "exhaust": -1, "trail": -1, "plateDeco": -1, "engine": -1, "horn": -1, "decals": [] } }],
  "stickers": { "owned": ["STK-S01", "STK-S02"], "equipped": ["STK-S01", "STK-S02", null, null, null] },
  "vipActive": false } }
```
- Per-car slots: `-1` = empty (stock look); `0` is the item with asset id 0 (TRL-001, UGL-001, EXH-001, ENG-001, HRN-001). Changed in BF9 (was 0 = empty): `bf9-slot-empty-client-changes.md`. Decals were never affected (`decalAssetId` 0 is DEC-001).
- `plate`: the plate shown on that car; an empty slot shows the shared default 4235 (`isDefault: true`, `display` "4235", its country from `PATCH /inventory/user/plate-country`). A bought plate's `country` is fixed.
- `decals`: zones `front`, `sideL`, `sideR`, `back`; `x` / `y` 0.0–1.0 inside the zone (0.5 / 0.5 = its default centre); `scale` 0.5–1.5. `radius` / `angle` stay for the legacy painter (`SideDecalManager`); `radius` = the car model's default zone size × `scale` when the car row has one.

## 2. Equip (new): `PATCH /inventory/user/equip`
Body: `{ "slot": "string", "assetId": "number|null", "carSkinAssetId": "number (optional, default = selected car)" }` → returns the loadout (section 1). `assetId: null` empties a slot (asset id 0 is a real item: CHR-001, PFR-001, NFR-001, TTL-001 …).

| slot | scope | notes |
|---|---|---|
| `character`, `nameFrame`, `title` | global | never empty (`null` → 400 `GARAGE_SLOT_REQUIRED`) |
| `photo`, `photoFrame` | global | `null` empties the slot |
| `car` | global | selects the car (`assetId` = car_skin id); same as `equipped_globalSkin` |
| `rims`, `underglow`, `exhaust`, `trail`, `plateDeco`, `engine`, `horn` | per car | `null` or `0` empties the slot |
| `plate` | per car | one plate on one car: equipping it on another car moves it; the old car shows the default 4235. `null`, `0` or 4235 = the default plate |

Errors (`{ code, message }`): `GARAGE_NOT_OWNED`, `GARAGE_CAR_NOT_OWNED`, `GARAGE_SLOT_REQUIRED` (empty character / name frame / title), `VIP_REQUIRED` (403: NFR-023 / TTL-050 without an active VIP; the legacy `PATCH /inventory/user/update` refuses them too), `GARAGE_SLOT_INVALID` (decal → use section 4).

## 3. Equip on all cars (new): `PATCH /inventory/user/equip-all-cars`
Body: `{ "slot": "string", "assetId": "number|null" }` → `{ "data": <loadout>, "cars": "number" }`. One tap, no confirmation, every owned car. `decal` and `plate` → 400 `EQUIP_ALL_NOT_ALLOWED` (Decals are per car; a plate goes on one car at a time). Identity slots → the same 400.

## 4. Decals (new): `PUT /inventory/user/decal`
Body: `{ "carSkinAssetId": "number (optional)", "zone": "front|sideL|sideR|back", "decalAssetId": "number|null", "x": "number 0–1", "y": "number 0–1", "scale": "number 0.5–1.5", "angle": "number (optional)", "flipped": "boolean (optional)" }` → the loadout. `decalAssetId: null` clears the zone. One decal per zone; the same design may sit in several zones; placements never transfer between cars (no all-cars call). Out-of-range `scale` / `x` / `y` or zone `top` → 400. Edited in the Garage only (never mid-match).

## 5. Stickers (new): `PUT /inventory/user/stickers`
Body: `{ "slots": ["STK-…"] }` (in slot order, 0–5 codes) → `{ "data": { "owned": [...], "equipped": [5 slots] } }` (same as `GET /inventory/user/stickers`). Add / remove / reorder = send the new order. 6 or more → 409 `STICKER_SLOTS_FULL` ("Remove one first"); a duplicate → 400 `STICKER_DUPLICATE`; an unowned code → 400 `STICKER_NOT_OWNED`. The in-match Sticker panel (HUD-05) shows the same slots.

## 6. Restore factory kit (new): `POST /inventory/user/restore-kit`
Body: `{ "carSkinAssetId": "number (optional)" }` → the loadout. The kit slots and kit decals come back (`kit` in section 1, owned items only). The plate is not part of a kit and stays.

## 7. My names (new, Authentication #22–24; INV-07)
- `GET /profile/names` → `{ "data": { "active": "string", "saved": ["string"], "nextFreeSwitchAt": "string|null", "canSwitch": "boolean", "rename_cards": "number" } }`. `saved` = up to 4 names, newest first (the generated name + names left with a Rename Card or a switch); a 6th pushes the oldest off the list (it stays reserved to the player).
- `POST /profile/names/switch` body `{ "username": "string" }` → the `PATCH /user/update` payload + `data.my_names`. Free, once every 7 days (server cooldown from the last switch): 409 `NAME_SWITCH_COOLDOWN` (+ `nextFreeSwitchAt`), 400 `NAME_NOT_SAVED`, 400 `USERNAME_UNCHANGED`. No Rename Card is used. `POST /profile/rename` (one card, no cooldown) keeps its route; its name rule now follows Garage #10 / INV-07: **3–16 characters, letters (Arabic included), numbers or `_`, no spaces** (was 3–30 with single spaces; 400 `USERNAME_INVALID`). Existing longer names stay; a free switch back to a saved name (e.g. a generated `Ahmed#4821`) is not re-checked.

## 8. Unchanged / additive
- `GET /inventory/user` (garage payload): each `owned_carSkins[]` row (and its `defaultConfig`) gets `eqpPlateDecoration`; each `eqpDecals[]` entry may carry `x`, `y`, `scale`. `PATCH /inventory/user/update` `car_configs[]` accepts `eqpPlateDecoration` and decal `x` / `y` / `scale`.
- `GET /inventory/user/items` `selectedCar` = the same selected car.
- VIP: `VipStatusService.isActive` returns false until M19 (Subscriptions).

## 9. Plate slot: "no plate" is `null` (2026-11-17)
- `car-configs.eqpPlateNumber` (and `defaultConfig.eqpPlateNumber`) is `null` for "no plate" (the shared default 4235 shows), no longer `0`. A plate whose asset id is `0` is a real plate: it equips and reads back as itself. Before, it was saved as 0 and came back as the default (the Garage showed 4235, and the legacy client, which reads `int?` with `>= 0`, put plate 0 on every empty car).
- Every response carrying `eqpPlateNumber` (`GET /inventory/user` car rows, `GET /car-config`, Drift Club car-grab stack items) sends `null` for no plate. `GET /inventory/user/loadout` `cars[].plate` is unchanged in shape (`assetId` 4235 + `isDefault: true` for no plate).
- Writes: `PATCH /inventory/user/equip` `{ slot: "plate", assetId: null | 4235 }` clears the plate; `assetId: 0` equips plate 0. `PATCH /car-config` / `car_configs[]` accept `eqpPlateNumber: null` (clear) and `0` (plate 0); moving a plate still clears it from the other cars.
- Migration `20261117090000-m16PlateNullEmpty` turns the stored 0s into null (`down` reverts). Restart the API (or wait 5 minutes) afterwards so `carConfigData:*` refreshes.

## 4b. Decal Flip (Decal System #16, 2026-11-18)
- Every decal zone carries `flipped` (boolean): the decal mirrored left ↔ right in place (same zone, position and scale). Swap is removed.
- `PUT /inventory/user/decal` takes `flipped`. When it is omitted, the zone keeps its stored flip if the same design is saved again; a new design starts unflipped.
- Loadout `cars[].decals[].flipped` and the `GET /inventory/user` / `GET /car-config` car rows (`eqpDecals[].flipped`, absent = not flipped) read it back.
- Stored with the legacy sign as well: a flipped decal's `radius` is negative, as the older clients pack it (`DecalPlacementPayload.PackRadius`) and every legacy reader unpacks it. `flipped` and the sign are always kept in step.
- Legacy `PATCH /inventory/user/update` `car_configs[]` and `PATCH /car-config` accept `eqpDecals[].flipped`:
  - when it is sent, it sets the sign;
  - without it, the sign decides (negative = flipped);
  - a 0 radius keeps the stored flip.
- No migration: older placements read as not flipped.

## 10. Name availability while typing (new): `GET /profile/names/available?username=<name>`
Garage #10 / INV-07: after a short pause in typing the client asks the server ("Checking…" → "✓ Available" / "Taken"). Read only: no Rename Card used, nothing written; `POST /profile/rename` checks again (a name can be taken in between). Same rules and order as rename: the same name as now → `USERNAME_UNCHANGED`; 3–16 characters, letters (Arabic included), numbers or `_` → else `USERNAME_INVALID`; a word on the strong-word list (`chat_filter`, Chat System #9) → `USERNAME_BLOCKED`; held by another Captain now (ignoring case) or another Captain's old name → `USERNAME_TAKEN`.

Schema:
```json
{ "data": { "username": "string", "available": "boolean", "code": "string|null" } }
```
Example:
```json
{ "data": { "username": "Falcon_7", "available": false, "code": "USERNAME_TAKEN" } }
```
- `username` = the name as rename would store it (trimmed). `code` is `null` when `available` is true.

## 11. Plate tag: `tier` on every plate read (Number Plate Economy #10, #21, #29 + Plate Tiers, 2026-11-18)
The server works out each plate's one tag word from its ID (it is not stored on the plate) and sends it as `tier`:
- `GET /inventory/user/items`: on every `number_plate_number` item.
- `GET /inventory/user/loadout` (and every write that returns the loadout): on `cars[].plate`.

Values: `Crown`, `Edition`, `Default`, `Prestige`, `Heritage`, `Short`, `Pattern`, `Classic`, `Standard`; `null` for free text that is not a Crown name. A number takes its highest class: Crown › Prestige › Heritage › Short › Pattern › Classic › Standard. The same lists hold in all 6 countries.

The Crown and Heritage lists live in the config key **`plate_tiers`** (M03 config, validated; editors Design + Live ops; no admin screen yet, M20 / M26). Its defaults are the GDD lists:
- **Crown:** 1- and 2-digit numbers in every code (leading zeros count: B 07); code A repeats A 1111 … A 9999; headline A 786, A 0001, A 0007, A 1000; names KING, SULTAN.
- **Heritage:** Hijri years 1400–1499; national days 2309, 0212, 2502, 2011, 1812, 1612; founding years 1932, 1961, 1970, 1971; dialling codes 966, 971, 965, 968, 974, 973 and 0966 … 0974; 00X = 001–009 and 0001–0009 (A 0001 is Crown).
- Prestige (3-digit repeats / steps, 4-digit repeats outside code A) and Short / Pattern / Classic / Standard are shape rules in the server, not config.

Schema (loadout plate):
```json
{ "assetId": "number", "isDefault": "boolean", "display": "string", "country": "string|null", "tier": "string|null" }
```
Example:
```json
{ "assetId": 990016, "isDefault": false, "display": "B 1971", "country": "KSA", "tier": "Heritage" }
```
- No migration: the key is seeded with its defaults on start (version 1) like every config key.

## Unity checklist
- [ ] Garage screens (INV-01…04, INV-07) read `GET /inventory/user/loadout` and write through sections 2–7; preview locally, never wait for a confirm dialog.
- [ ] Apply the selected car + its loadout in race, Lobby, Profile 3D, replay (legacy `ApplyServerEquippedCar` + `EquippedLoadoutStore`).
- [ ] Decal editor sends `x` / `y` / `scale` per zone; the legacy painter keeps using `radius` / `angle`.
- [ ] Plate: one plate per car, camera to the car's front on select; default plate country picker only on 4235.
- [ ] HUD-05 Sticker panel order = `stickers.equipped`.
- [ ] INV-07: My names list + free switch countdown; "Get Rename Cards" → STO-27.
- [ ] Plates (§9): treat `eqpPlateNumber: null` as no plate and `0` as plate 0 (the legacy `int?` + `>= 0` readers already do).
- [ ] Decal Flip (§4b): mirror the zone's decal on the car from `flipped`; send `flipped` with every decal save.
- [ ] INV-07 (§10): ask `GET /profile/names/available` after a short typing pause; Rename only on "✓ Available".
- [ ] Plate tag (§11): show the server's `tier`; the local rules are only a fallback when the field is missing.
