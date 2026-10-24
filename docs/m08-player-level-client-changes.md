# M08 Player Level (L50 cap, level-up RC, level reward table) — client and admin changes

Backend branch `gdd-build`. Rules: GDD Level Rewards (FINAL, reviewed 2026-10-23) R1, R6, R8, R9, R13 + sheet Levels; Currency System #1 (milestone RC = level-up 50 RC, config); Categories C42 (Rename Card RNC-001 at L12); decision A5 (2026-10-21: cap silently). Admin board: ADM-49 Level rewards (`ADM-49-Level.dc.html`, Admin canvas).

The LXP trigger from match settle / Training stays with G01/G06 (paused). Every LXP credit already runs the level service: `WalletService.grant` (asset `LXP`), the legacy settle `$inc`, and the legacy daily reward XP.

## 1. Curve and cap (B3)

- Level N → N+1 costs **100 × N** LXP: L2 = 100, L12 = 6,600, L49 = 117,600, **L50 = 122,500** (`src/modules/playerlevel/level-curve.ts`). The env curve (`LEVEL_BASE_XP` / `LEVEL_MUTIPLIER`) and the legacy `playerlevels` collection are no longer read (the env vars stay in `env.validation.ts`, untouched).
- **LXP stops at Level 50.** `users.totalXp` never goes above 122,500: the ledger projection and the legacy `$inc` clamp atomically (`max(old, min(old + delta, 122,500))`). The LXP ledger row records only what was added (`meta.level_cap: true` when clamped); at the cap no row is written and `granted` is 0.
- New user field `isMaxLevel` (bool, default false), set with the level. New accounts start at `levelTarget` 100 (was the env value).

## 2. Level-up pay (B4)

Each level reached L2–L50 pays, once per player and level (`reward_grants` key `level_up:<user>:<level>`, kind `level_up`):
- **`economy.level_up_rc` RC** (default 50) through `WalletService.grant`, source `milestone`, `referenceType: level_up`, × Prosperity Index (as all milestone RC);
- **the level's item** from `level_rewards` through inventory (MF5 reward-grant path). A placeholder item or an item with no catalog row yet is stored as `pending_catalog` for the catalog backfill (M15); the Rename Card is a consumable (never `already_owned`).
- Several levels in one grant pay each level in order. Level and `levelTarget` are claimed after the grants (`setLevelIfHigher`), so a failed grant is retried by the next LXP credit.
- Analytics EV-022 `level_up` `{ level, lxp_total }`, once per level.
- No retroactive RC or items for levels reached before M08.

## 3. Config key `level_rewards` (T35; editors ADMIN + DESIGN, no approval), new

`{ levels: [50 × { level, set, category, rarity, milestone, star, anchor, item_id, placeholder }] }` — the GDD Levels table.
- `category`: `post_match_stamp | drift_trail | decals | name_frame | car | player_title | number_plate_decoration | photo_frame | character_emote | exhaust_fx | rename_card | photo | engine_sound_pack | horn_sound | sticker_animated | companion` (never currency).
- `rarity`: `common | uncommon | rare | epic | legendary | royal | utility` (L12 only).
- `star`: the GDD ★ (L5, 10, 15, 20, 25, 30, 35, 40, 45, 50); `milestone`: GDD text without the ★; `anchor`: L1, L5, L10 and every 5.
- **Only `item_id` / `placeholder` are config.** Every other column must equal the GDD row (400 otherwise: "change it in the GDD").
- `item_id`: `<PREFIX>-###` with the category's prefix (STP, TRL, DEC, NFR, CAR, TTL, PDC, PFR, EMO, EXH, RNC, PHO, ENG, HRN, STK, CMP), never used by two levels; or the placeholder `<PREFIX>-TBD-L<NN>` with `placeholder: true`.
- Default: **RNC-001 at L12**; every other level a placeholder (Level Rewards Open Item #1 item IDs, #2 set car models). Set cars: `CAR-TBD-L05` Common, `CAR-TBD-L11` Rare, `CAR-TBD-L21` Epic, `CAR-TBD-L31` Legendary, `CAR-TBD-L50` Royal; Royal companion `CMP-TBD-L45`.

## 4. API (Unity)

### `GET /playerlevel/findall` — now the 50-level table from config

```json
{ "data": [ {
  "level": "number", "levelName": "string", "requiredXp": "number", "lxp_from_previous": "number",
  "reward_type": "string|null", "reward_name": "string", "quantity": "number",
  "item_id": "string", "placeholder": "boolean", "category": "string", "rarity": "string",
  "set": "number", "star": "boolean", "anchor": "boolean", "milestone": "string|null",
  "level_up_rc": "number", "is_max_level": "boolean" } ] }
```
```json
{ "data": [ { "level": 50, "levelName": "Level 50", "requiredXp": 122500, "lxp_from_previous": 4900,
  "reward_type": "car_model", "reward_name": "CAR-TBD-L50", "quantity": 1,
  "item_id": "CAR-TBD-L50", "placeholder": true, "category": "car", "rarity": "royal",
  "set": 5, "star": true, "anchor": true, "milestone": "Grand finale — Set 5 Royal car",
  "level_up_rc": 50, "is_max_level": true } ] }
```
`requiredXp` = total LXP to reach the level (old meaning, new curve). `reward_type` is null where the catalog has no type yet (number plate decoration, animated sticker, Rename Card). `reward_image_no` is gone. No Redis copy any more (`playerLevelData:all:lang:*` is not written).

### Profile / login payloads (`GET /user/find`, login, signup, `PATCH` profile, scoreboard snapshot)

- New `is_max_level: boolean`.
- `currentBase_XP` = LXP at the start of the current level (curve); `xpFillImage_Percentage` 0–1, **1 at the cap** (was a division by zero at the top level).

### `GET /level-progress/user/popup`

New fields `item_code` (string, may be a `-TBD-` placeholder), `rc` (level-up RC granted), `is_max_level`. `assetType` / `assetId` are present only when the item was granted to inventory; `amt_text` is `+1` otherwise.

## 5. Currency guards

- `incrementWallet` no longer writes `totalCoins` (logs `CURRENCY_OUTSIDE_LEDGER`): the legacy settle's coins are dropped until G01 pays match RC through the ledger.
- Inventory grants (`grantInventoryCredits`) refuse currency rows (log `CURRENCY_OUTSIDE_LEDGER`; items in the same batch still go through).
- Reward-grant items (level, achievement tier, rank-up, incl. legacy catalog fallbacks) whose catalog row is currency/XP/combo are not granted: item status `refused`, log `REWARD_ITEM_IS_CURRENCY`.

## 6. Migration `20261024070203-m08PlayerLevelCap`

- Accounts above L50 (level > 50 or totalXp > 122,500): level 50, totalXp 122,500, levelTarget 122,500, isMaxLevel true; one `admin_audit_log` row each (role SYSTEM, old → new). No clawback, no retroactive rewards.
- Other accounts: re-aligned to the curve without grants (level = the level their LXP reaches, never lowered; levelTarget from the curve); a level change gets an audit row, levelTarget-only changes one summary row.
- Seeds `level_rewards` v1 if absent (the API also seeds it on boot).
- `down`: restores audited users and deletes the seeded v1.

## 7. Admin (`driftgame_admin`, `GDD-Admin`)

ADM-49 Level rewards (`/level-rewards`, Design config nav) edits `level_rewards` through the game T35 API: item per level, by set; category, rarity, cumulative LXP, milestone and the level-up RC (from `economy`, ADM-42) read-only. The legacy Player Levels page and the admin `admin/playerlevel` create/update/delete routes are removed (reads kept).

## Unity checklist (U1/U2, after Smit's Level board PRG-06)

- [ ] Level service from `GET /playerlevel/findall` + `GET /level-progress/user/popup`; delete the local XP curve.
- [ ] Lobby/profile level badge reads `level`, `xpFillImage_Percentage`, `is_max_level`; at the cap show a full bar + "Max level".
- [ ] Level-up popup shows `rc` and the item (`item_code`; placeholder items show the category art until named).
- [ ] Never send xp/coins/totals; `totalCoins` is legacy and no longer grows.
- [ ] `RewardsUI` (`MAX_LEVEL=100`, local curve) is G06.
