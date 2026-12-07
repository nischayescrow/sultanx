# M06 Onboarding (Session 1): starter loadout + control scheme

Backend branch `gdd-build`. The shipped Unity client keeps working without an update: the garage payload gains one optional field (`itemCode`), new accounts get two more owned items, and `gameControlType` no longer accepts `2`.

Rules: Garage › Starter Loadout, Store Catalog (NFR-S01, TTL-S01), Onboarding Session 1 (0:05 glimpse, 0:10 scheme pick), Settings R2, decision A4 (new accounts only, no back-fill).

## 1. Starter loadout (new accounts only)

At account creation the inventory owns and equips:

| GDD id | Catalog row | Name | Rarity |
|---|---|---|---|
| NFR-S01 | `name_frame` assetId **10** | Starter Line | Common |
| TTL-S01 | `player_title` assetId **46** | Starter Captain | Common |

- Hidden, not for sale: no `gameData`/store row; catalog `metaData = { itemCode, hidden: true }`.
- Built from the config list `STARTER_ITEM_CODES` (`src/modules/player-inventory/starter-loadout.ts`), matched by `metaData.itemCode`. They win over the default-equip pick for their slot.
- The ownership record (`gameDataTrxn`, source `DEFAULT_SYSTEM`) is written with the other starter assets.
- **Existing accounts are unchanged** (no back-fill, no change on login).
- **Starter sticker set: open.** `STARTER_STICKER_CODES` is empty because the STK-### roster is not authored (Store Catalog Open Item 1, SX-084). There is no sticker inventory type yet (M15/M16).
- Not in M06: the free Rename Card (M21); CHR-001 and CAR-001 + kit come from the existing default catalog.

## 2. Garage payload (`GET /inventory/user`)

Every `owned_*` asset entry may carry `itemCode` (the permanent GDD id) when its catalog row has one. Only the starter rows have it today.

Schema:

```json
{
  "data": {
    "owned_nameFrame": [
      { "assetId": "number", "assetUniqueId": "string", "assetName": "string", "assetRarity": "string", "itemCode": "string", "isNew": "boolean" }
    ],
    "equipped_nameFrame": "number",
    "owned_titles": [
      { "assetId": "number", "assetUniqueId": "string", "assetName": "string", "assetRarity": "string", "itemCode": "string", "isNew": "boolean" }
    ],
    "equipped_title": "number"
  }
}
```

Example (new guest):

```json
{
  "data": {
    "owned_nameFrame": [
      { "assetId": 10, "assetUniqueId": "name_frame10", "assetName": "Starter Line", "assetRarity": "common", "itemCode": "NFR-S01", "isNew": false }
    ],
    "equipped_nameFrame": 10,
    "owned_titles": [
      { "assetId": 46, "assetUniqueId": "player_title46", "assetName": "Starter Captain", "assetRarity": "common", "itemCode": "TTL-S01", "isNew": false }
    ],
    "equipped_title": 46
  }
}
```

(The dev catalog's default set also grants other frames/titles; they are listed too.)

## 3. Control scheme (`game-setting`)

`controls.gameControlType` (Settings R2: the FTU-03 pick becomes the Settings default):

| Value | Scheme |
|---|---|
| `0` | Tap buttons (schema default; Unity RCC TouchScreen) |
| `1` | Steering wheel (Unity RCC SteeringWheel) |

`2` (tilt, legacy Gyro) is not a GDD scheme and is now rejected with 400 on `PATCH /game-setting/update/:id`. No stored setting on dev used it (all 1,354 = 0).

Save: `GET /game-setting/user` → `data.id`; `PATCH /game-setting/update/{id}` with `{ "controls": { "gameControlType": 1 } }`.

### Unity checklist

- [ ] FTU-01 cards 4/5 read `owned_nameFrame` / `owned_titles` entries with `itemCode` `NFR-S01` / `TTL-S01` (name, rarity, id); no hard-coded names.
- [ ] Name-frame sprite lists indexed by assetId need an entry at **10** (or use the bounds-safe `GetNameFrame`).
- [ ] FTU-03 saves `0` (Tap buttons) or `1` (Steering wheel); never `2` (legacy Gyro/tilt). Legacy SET-05 tilt button: remove in M12.
- [ ] Re-login reads the saved scheme from `GET /game-setting/user`.

## 4. Database

Migration `20261023052211-m06StarterLoadout` inserts the two `assetData` rows (idempotent; fails loudly if assetId 10/46 is taken by another item). `down` removes them. Restart the server after `migrate:up` so the default-inventory cache is rebuilt (`onModuleInit`).
