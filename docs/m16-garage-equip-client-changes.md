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
      "decals": [{ "zone": "string", "decalAssetId": "number", "x": "number", "y": "number", "scale": "number", "radius": "number", "angle": "number" }],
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
    "rims": 3, "underglow": 2, "exhaust": 0, "trail": 0, "plateDeco": 0, "engine": 0, "horn": 0,
    "decals": [{ "zone": "sideL", "decalAssetId": 1, "x": 0.2, "y": 0.75, "scale": 1.4, "radius": 0, "angle": 0 }],
    "plate": { "assetId": 4235, "isDefault": true, "display": "4235", "country": "UAE" },
    "kit": { "rims": 5011, "underglow": 5012, "exhaust": 0, "trail": 0, "plateDeco": 0, "engine": 0, "horn": 0, "decals": [] } }],
  "stickers": { "owned": ["STK-S01", "STK-S02"], "equipped": ["STK-S01", "STK-S02", null, null, null] },
  "vipActive": false } }
```
- Per-car slots: `0` = empty (stock look). **Known clash (flagged):** six store accessories kept the legacy asset id 0 in M15 (UGL-001, EXH-001, TRL-001, ENG-001, HRN-001, DEC-001), so on a car slot they read as empty. Decals are not affected (`decalAssetId` 0 is DEC-001).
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
Body: `{ "carSkinAssetId": "number (optional)", "zone": "front|sideL|sideR|back", "decalAssetId": "number|null", "x": "number 0–1", "y": "number 0–1", "scale": "number 0.5–1.5", "angle": "number (optional)" }` → the loadout. `decalAssetId: null` clears the zone. One decal per zone; the same design may sit in several zones; placements never transfer between cars (no all-cars call). Out-of-range `scale` / `x` / `y` or zone `top` → 400. Edited in the Garage only (never mid-match).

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

## Unity checklist
- [ ] Garage screens (INV-01…04, INV-07) read `GET /inventory/user/loadout` and write through sections 2–7; preview locally, never wait for a confirm dialog.
- [ ] Apply the selected car + its loadout in race, Lobby, Profile 3D, replay (legacy `ApplyServerEquippedCar` + `EquippedLoadoutStore`).
- [ ] Decal editor sends `x` / `y` / `scale` per zone; the legacy painter keeps using `radius` / `angle`.
- [ ] Plate: one plate per car, camera to the car's front on select; default plate country picker only on 4235.
- [ ] HUD-05 Sticker panel order = `stickers.equipped`.
- [ ] INV-07: My names list + free switch countdown; "Get Rename Cards" → STO-27.
- [ ] Plates (§9): treat `eqpPlateNumber: null` as no plate and `0` as plate 0 (the legacy `int?` + `>= 0` readers already do).
