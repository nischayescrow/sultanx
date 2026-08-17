# feature/invCarThemeFlow — Unity / client change notes

Track every API, response, and socket payload change on this branch so Unity can update before deployment.

---

## 2026-08-14 — Remove badges from inventory & profile

### Summary

Badges are fully removed from player inventory and profile surfaces. Catalog type `badge` (`AssetType.BADGE`) is gone. Clients must stop reading/writing any badge fields.

### HTTP APIs

#### `GET /inventory/user` (garage)

**Removed response keys**

| Key | Was |
|-----|-----|
| `owned_badges` | Array of owned badge assets |
| `equipped_badges` | Slot map `{ "1" \| "2" \| "3": assetId \| null }` |

**Action:** Delete garage UI / parsing for owned and equipped badges. Emote slots are unchanged (`owned_playerEmotes`, `equipped_playerEmotes` slots 1–5).

#### `PATCH /inventory/user/update`

**Removed request key**

| Key | Was |
|-----|-----|
| `equipped_badges` | Partial slot patch, e.g. `{ "1": 71, "2": null }` |

Sending `equipped_badges` is now rejected as an unknown / non-whitelisted field (400).

**Action:** Remove any equip/clear badge PATCH payloads.

### Profile / friends / recent players

Shared profile shape from `getUserWithEqpInventory` / `getUsersWithEqpInventory` (used by friend list, friend requests, recent players):

**Removed response key**

| Key | Was |
|-----|-----|
| `equipped_badges` | `{ 1\|2\|3: { [assetId]: name } \| NO_BADGE placeholder }` |

**Still present (unchanged)**

- `equipped_avatarFrame`
- `equipped_nameFrame`
- `equipped_title`
- rank / level / picture / avatar / live_status fields

**Action:** Remove badge slot UI on friend cards, friend-request cards, and recent-player rows.

### Socket events

#### Friend presence / profile patch (`friend:presence:changed` and related friend snapshot patches)

`equipped_badges` is no longer a localized friend-profile field and will not appear in friend profile patches.

**Action:** Stop expecting `equipped_badges` on friend snapshot / presence patches.

### Catalog / store

- Querying store or catalog with `assetType=badge` is invalid (enum removed).
- Any local badge asset tables / addressables keyed as `badge` should be retired.

### Data migration (server)

Mongo migration `20260814123000-removeBadgeInventoryAndCatalog` removes:

- `player-inventory.eqpBadges` / `ownBadges`
- `assetData` docs with `assetType: "badge"`
- related `gameData` rows (including combo item refs)
- `store` rows pointing at those gameData ids

Redis inventory caches should be flushed at deploy time.

### Unity checklist

- [ ] Garage: remove owned/equipped badge UI and parsers
- [ ] Garage PATCH: stop sending `equipped_badges`
- [ ] Friend / recent / profile: remove badge slots
- [ ] Socket friend patches: ignore / remove `equipped_badges`
- [ ] Catalog/store: remove badge asset type handling
)
