# MF13 · Cosmetics cut + Starter Stickers — client changes

GDD 2026-11-16 (Categories, Level Rewards, Rank Rewards, Chat #10–13 / #26, Notifications); Ashish answers 2026-11-16.

## 1. Level rewards (`GET /playerlevel/findall`, `level_rewards` config)
- Categories `post_match_stamp`, `character_emote`, `companion` no longer exist.
- L1 / 23 / 30 / 39 / 40 / 46 → `decals` (`DEC-TBD-Lnn` until the GDD names the items), L9 → `sticker_animated` (`STK-TBD-L09`), L45 → `drift_trail` Royal, milestone `Royal Drift Trail (level-exclusive)` (`TRL-TBD-L45`).
- Stored config written before MF13 is read upgraded; migration `20261116090000-mf13CosmeticsCut` writes the new active version.

## 2. Rank reward
- Ameer's rank-up item is now **DEC-041** "Ameer's Royal Seal" (a Decal shown on the car), was STP-007.

## 3. Starter Stickers — `GET /inventory/user/stickers` (new)
Grants STK-S01…S12 (owned by everyone) with S01–S05 in the 5 slots to an account that owns no sticker yet (idempotent); new accounts get the same at sign-up. Slots keep the stored order; a slot whose code is not owned reads `null`.

Schema:
```json
{ "data": { "owned": ["string"], "equipped": ["string", "null"] } }
```
Example:
```json
{ "data": { "owned": ["STK-S01","STK-S02","STK-S03","STK-S04","STK-S05","STK-S06","STK-S07","STK-S08","STK-S09","STK-S10","STK-S11","STK-S12"], "equipped": ["STK-S01","STK-S02","STK-S03","STK-S04","STK-S05"] } }
```
`equipped` always has 5 entries. Codes map 1:1 to the 12 build emojis (S01 = emoji index 0 … S12 = index 11).

## 4. In-match sticker send
No server path: stickers go over the Vivox room text channel (G07). Payload = sticker id only (`STK-Sxx`); the 1 per 2 s limit is enforced on the client.

## 5. Copy
- NT-019 name "VIP member car reveal"; segment SG-07 "Sultan's VIP Circle".

## Unity checklist
- [ ] Read `GET /inventory/user/stickers` for the HUD-05 Sticker panel (5 equipped, slot order).
- [ ] Send / receive `STK-Sxx` ids; 1 per 2 s; spectators can't send.
- [ ] Level reward rows: no stamp / emote / companion icons.
