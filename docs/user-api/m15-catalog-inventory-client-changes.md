# M15 · Catalog, item master, inventory: client changes

GDD 2026-11-16 (Store Catalog, Categories, Car Instance & Kit, Rank Rewards, Daily Reward, Battle Pass S1, Number Plate Economy, Garage). Backend `gdd-build`.

## 1. Item master (new): `GET /catalog`
One server catalog with the permanent GDD item ids (`PREFIX-###`, kit items `CAR-###-K#`, reserved `-S##` / `CAR-M##`). Built from the GDD by `tools/m15_catalog/build_catalog.py` → `src/modules/catalog/data/catalog.items.json` (474 items: store 109, BP S1 162, kit 148, starter 16, daily 16 + Day 7 exclusives 8, rank 5, models 7, VIP 2, tournament 1). No Emote / Stamp / Companion items.

Query: `assetType` (e.g. `decal`), `source` (`store`, `starter`, `vip`, `tournament`, `rank`, `daily`, `daily_exclusive`, `bp`, `kit`, `model`), `includeHidden=true` (starter / VIP items are hidden by default).

Schema:
```json
{
  "data": [{
    "itemCode": "string", "assetType": "string|null", "assetId": "number|null", "name": "string",
    "rarity": "string|null", "priceRc": "number|null", "priceRg": "number|null",
    "free": "boolean", "limited": "boolean", "hidden": "boolean", "neverSold": "boolean", "sellable": "boolean",
    "earnedEdition": "boolean", "source": "string", "carCode": "string|null", "kitSlot": "string|null",
    "modelCode": "string|null", "kit": ["string"], "release": "string|null", "placeholder": "boolean",
    "photos": ["number"], "photosToMake": "number|null"
  }],
  "total": "number",
  "defaultPlate": { "assetId": "number", "displayNumber": "string", "countries": ["string"] }
}
```
Example (one item):
```json
{ "data": [{ "itemCode": "CAR-004", "assetType": "car_skin", "assetId": 2, "name": "Dune Runner", "rarity": "rare",
  "priceRc": 10000, "priceRg": 1000, "free": false, "limited": false, "hidden": false, "neverSold": false, "sellable": true,
  "earnedEdition": false, "source": "store", "carCode": null, "kitSlot": null, "modelCode": "MDL-001",
  "kit": ["CAR-004-K1", "CAR-004-K2", "CAR-004-K3"], "release": "Drop 01 · 07 Jan 2027 (launch)", "placeholder": false }],
  "total": 1, "defaultPlate": { "assetId": 4235, "displayNumber": "4235", "countries": ["UAE", "KSA", "KWT", "QAT", "BHR", "OMN"] } }
```
`GET /catalog/item/:code` → `{ "data": <one item> }`; unknown id → 404.

Photo packs (Ashish 2026-11-18): PHO-001 Desert Pack `photos` = build photos 0–5, PHO-002 Racing Pack 6–11, PHO-003 Royal Pack 12–15 (`photosToMake: 2`). `photos` / `photosToMake` are null on every other item. Starter Stickers STK-S07…S12 = Stars, Surprise, Think, Angry, Sleep, Roar.

Asset ids are fixed per item id in every environment: legacy rows keep theirs (CAR-001 = `car_skin` 0, MDL-001 = `car_model` 0, NFR-S01 = 10, TTL-S01 = 46 …); new items `1000 + number` (DEC-041 → 1041), `-S##` → `900 + n` (STK-S01 → 901), `CAR-M##` → `800 + n`, kit `CAR-NNN-Kk` → `5000 + NNN×10 + k`. Model ↔ themed car: `car_model` (MDL) = the model, `car_skin` (CAR) = the themed car (owned unit), its `parentAssetId` = the model.

## 2. Owned items (new): `GET /inventory/user/items`
Every owned item with its source and date (Garage #5 ownership record), the stickers, and the driven car. This list is the client's inventory.

Schema:
```json
{ "data": {
  "items": [{ "itemCode": "string|null", "assetType": "string", "assetId": "number|null", "name": "string",
    "rarity": "string|null", "source": "string", "acquiredAt": "string|null", "isNew": "boolean",
    "equipped": "boolean", "earnedEdition": "boolean", "country": "string|null", "countryFrom": "string|null", "defaultPlate": "boolean" }],
  "total": "number",
  "selectedCar": { "carSkinAssetId": "number|null", "carModelAssetId": "number|null", "itemCode": "string|null" }
} }
```
Example:
```json
{ "data": { "items": [
  { "itemCode": "CAR-001", "assetType": "car_skin", "assetId": 0, "name": "Stallion Standard", "rarity": "common", "source": "starter", "acquiredAt": "2026-11-16T08:16:05.300Z", "isNew": false, "equipped": true, "earnedEdition": false },
  { "itemCode": "DEC-041", "assetType": "decal", "assetId": 1041, "name": "Ameer's Royal Seal Decal", "rarity": "rare", "source": "rank_item", "acquiredAt": "2026-11-16T09:01:00.000Z", "isNew": true, "equipped": false, "earnedEdition": false },
  { "itemCode": null, "assetType": "number_plate_number", "assetId": 4235, "name": "4235", "rarity": "common", "source": "starter", "acquiredAt": "2026-11-16T08:16:05.300Z", "isNew": false, "equipped": false, "earnedEdition": false, "country": "KSA", "countryFrom": "region", "defaultPlate": true },
  { "itemCode": "STK-S01", "assetType": "sticker", "assetId": 901, "name": "Like", "rarity": "common", "source": "starter", "acquiredAt": "2026-11-16T08:16:05.300Z", "isNew": false, "equipped": true, "earnedEdition": false }
], "total": 4, "selectedCar": { "carSkinAssetId": 0, "carModelAssetId": 0, "itemCode": "CAR-001" } } }
```
`source`: `starter`, `default` (live-ops default set), `store`, `level_up`, `rank_item`, `season_trail`, `daily`, `mission`, `achievement_tier`, `reward`, `migration`; `legacy` = a row from before M15 (no date). `packCode` / `packName` only on build photos (e.g. photo 7 → `PHO-002` "Racing Pack"); `country` / `defaultPlate` only on plates; `countryFrom` only on the default plate (`default`, `migration`, `region`, `captain`).

## 3. Default plate country (new): `PATCH /inventory/user/plate-country` (Captain) and `/plate-country/region` (device)
Rule (Number Plate Economy #3; Ashish §22 #3, 2026-11-17): the default plate 4235 starts on the **device region's GCC country** (UAE, KSA, Kuwait, Qatar, Bahrain, Oman), **else UAE**; the Captain can change it free, any time. Only the default plate changes country; a bought plate keeps the country it was bought for.
- New accounts start on `country: "UAE"`, `countryFrom: "default"`.
- **Device region** (client, once per session after login while `countryFrom` is `default` / `migration` or the country is null): body `{ "region": "SA" }` (ISO 2/3-letter code or a locale tag such as `ar-SA`; `""` when unknown) → `{ "data": { "assetId": 4235, "country": "KSA", "applied": true } }`. Non-GCC / unknown → `UAE`. A `region` or `captain` country is kept: `applied: false` with the current country. Body over 35 characters or not a string → 400.
- **Captain**: body `{ "country": "UAE" | "KSA" | "KWT" | "QAT" | "BHR" | "OMN" }` → `{ "data": { "assetId": 4235, "country": "KSA" } }` (sets `countryFrom: "captain"`). Other values → 400; no default plate → 404 `DEFAULT_PLATE_NOT_OWNED`.

## 4. Changed: `GET /inventory/user` (garage payload)
- Every owned entry may carry `source`, `acquiredAt`, (plates) `country` and (build photos in `owned_avatars`) `packCode` / `packName`; `itemCode` now shows on legacy rows the GDD names (e.g. `car_skin` 0 = `CAR-001`).
- New list `owned_plateDecorations` (PDC-###; per-car equip comes with M16).
- `owned_plateNumbers` holds the default plate `assetId` 4235 for new accounts (and existing ones after the migration).
- Names: `player_title` 0 = "Sand Racer" (TTL-001), 6 = "Phantom Captain" (TTL-007) after the migration.

## 5. Starter loadout (account creation, once)
CHR-001, CAR-001 (+ MDL-001, its car-config row), NFR-S01 + TTL-S01 equipped, STK-S01…S12 (S01–S05 in the 5 slots), default plate 4235 (UAE until the device region arrives), and the L1 level reward (a Decal; `pending_catalog` until its item id is named). A second call / re-login adds nothing.

## 6. Unchanged
`GET /inventory/user/stickers` keeps `{ data: { owned, equipped[5] } }`; stickers granted later (Daily, BP, Level) now land in `owned`. `GET /store/list` never lists a hidden / never-sold catalog item.

## Unity checklist
- [x] `SxInventory` (`SultanX/Core/Runtime/Inventory`) reads `GET /inventory/user/items` after the garage read; ownership answers come from it.
- [x] `SxCatalog` reads `GET /catalog` (DTOs only; screens in M16 / M17).
- [x] `InventoryAsset` gets `itemCode`, `source`, `acquiredAt`, `country`; `UserInventoryData.owned_plateDecorations`.
- [x] PlayerPrefs ownership keys removed: `car_{CarID}`, `Buy{Hood,Fbumper,Rbumper,Spoiler,Rim}_*`, `CharacterUnlocked_*`, the owned list in `drift_garage_v2`.
- [x] `SxInventory.SendDeviceRegionIfDefault` (after each inventory read; once per session) with `SxDeviceRegion` (Android `Locale.getDefault().getCountry()`, else `RegionInfo`).
- [x] `SxOwnedItem.packCode` / `packName` (Garage Photos tab shows the pack name).
- [ ] M16: default-plate country picker (`PATCH /inventory/user/plate-country`), Garage › Stickers, plate decorations per car.
