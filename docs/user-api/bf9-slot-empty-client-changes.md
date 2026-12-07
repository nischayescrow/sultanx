# BF9 · Per-car slots: "empty" is -1, asset id 0 is a real item — client changes

Found in M17 Play Mode: TRL-001 Sand Scratch (trail, asset id **0**) could be bought but never equipped, because the
Garage's per-car slots used 0 for "empty". Affected slots: rims, underglow, exhaust, trail, plate deco, engine, horn
(plates moved to `null` in M16; decals are a list). Affected items today: TRL-001, UGL-001 White Glow, EXH-001 Spark
Trail, ENG-001 Deep V8 Rumble, HRN-001 Classic Horn.

## 1. Responses: -1 = empty
Every response that carries a per-car slot sends **-1** for an empty slot and the asset id otherwise; **0 is the item
with asset id 0**.

| Route | Fields |
|---|---|
| `GET /inventory/user/loadout` (and every equip / decal / restore-kit answer) | `cars[].rims / underglow / exhaust / trail / plateDeco / engine / horn` and the same in `cars[].kit` |
| `GET /inventory/user` | `owned_carSkins[].eqpRims / eqpExhaustFx / eqpUnderglow / eqpDriftTail / eqpEngineSound / eqpHornSound / eqpPlateDecoration` and the same in `defaultConfig` |
| `GET /inventory/profile/:playerId` | `car_config.eqp*` (same fields) |
| `GET /challenge/all` (Car Grab stack) | `eqpRims / eqpExhaustFx / eqpUnderglow / eqpDriftTail / eqpEngineSound / eqpHornSound` (a missing combo piece) |

-1, not `null`: every client build parses these as numbers (the M16 Garage as `int`, which a JSON null breaks), and
older builds already read a negative id as "nothing".

`eqpPlateNumber` is unchanged (`null` = no plate, M16 §9).

Example (`GET /inventory/user/loadout`, one car with Sand Scratch on and nothing else):
```json
{ "carSkinAssetId": 0, "carModelAssetId": 0, "itemCode": "CAR-001",
  "rims": -1, "underglow": -1, "exhaust": -1, "trail": 0, "plateDeco": -1, "engine": -1, "horn": -1,
  "decals": [],
  "plate": { "assetId": 4235, "isDefault": true, "display": "4235", "country": "UAE", "tier": "Default" },
  "kit": { "rims": 5011, "underglow": 5012, "exhaust": -1, "trail": -1, "plateDeco": -1, "engine": -1, "horn": -1, "decals": [] } }
```

## 2. Requests: `null` or -1 empties a slot
- `PATCH /inventory/user/equip` and `/equip-all-cars`: `assetId: null` empties the slot (unchanged); `assetId: 0`
  equips the item with asset id 0.
- `PATCH /inventory/user/update` (`car_configs[]`) and the car-config routes: `null` or `-1` empties a slot; `0` is
  the item.
- **Older builds** that still send `0` for "empty": a 0 for a slot whose asset 0 the Captain does not own empties the
  slot (it can only mean that); a 0 the Captain owns equips it.
- Asset id 0 is now checked like any other id (owned, or 400 / `GARAGE_NOT_OWNED`); this includes decal DEC-001.

## 3. Store
- The M17 hide is gone: ENG-001, EXH-001, HRN-001, TRL-001 and UGL-001 are on every Store surface again and can be
  bought. `NOT_EQUIPPABLE` is no longer sent (keep the client's handling as a harmless fallback).
- Buy → equip: the item's asset id (0) goes to `PATCH /inventory/user/equip` like any other.

## 4. Database and rollout
- `car-configs` (and `defaultConfig`) store `null` for an empty slot. Rows the BF9 API writes carry
  `slotEmptyNull: true`; on a row without it (written before BF9) a 0 is an empty slot, so old rows read correctly
  before and after the migration. The first BF9 write to such a row turns its other 0s into `null` and marks it.
- A 0 the Captain does not own also reads as empty (it can only be an old empty).
- Migration `20261121090000-bf9SlotNullEmpty`: on unmarked rows every 0 becomes `null` and the row is marked; marked
  rows are never touched, so it is safe at any time after the BF9 API is live; a second run changes nothing; `down`
  puts 0 back. Dry run (read only): `node --env-file=.env scripts/bf9-slot-null-empty-dryrun.mjs`.
- Kits keep a kit item whose asset id is 0; Restore factory kit brings it back.

## Unity checklist
- [ ] M16 Garage: a slot is empty when it is -1 (or a 0 the Captain does not own, from a server before BF9); the
      id-0 items show and equip (`GarageFlow.SlotItem`).
- [ ] Legacy importers (`GarageEquipBridge`, `GarageServerSync`, `EquippedLoadoutStore`): -1 clears the slot, never
      falls back to the kit or to trail / glow 0.
- [ ] The car: no trail = RCC's stock strip (`DriftTrailIndex` -1); no glow = neon off; underglow tile 0 is White Glow.
- [ ] Race / Drift Club / Car Grab / replay / profile carry -1 for "no trail" (`CAR_Data_SYNC.DriftTrailID`).
- [ ] Store: `NOT_EQUIPPABLE` handling stays as a fallback.
