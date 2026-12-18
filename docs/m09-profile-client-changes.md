# M09 Profile, Mini-Card, Statistics and Match History — client changes

Backend branch `gdd-build`. Rules: GDD Player Profile (FINAL, reviewed 2026-10-20) #1–14; Player Statistics & Match History (FINAL, 2026-10-20) #1–13 + sheets Statistics / Match History; Tycoon Economy #8 (Fortune); Categories (one Username, Rename Card); decisions A1-tag (the 10-digit numeric `playerId` is the Player ID) and O4 (Mini-Card shows Player Level). Boards: canvas 4 `Profile-MiniCard`, `Profile-Character-Self/-Car/-Other`, `Profile-Unavailable`, `Profile-Stats-*`, `Profile-History-6a/6b/6c`; canvas 5 `ECO-03a/b/c`.

Everything is read-only and computed by the server. The client sends only a Player ID and filters; there is no write route.

## 1. `GET /profile/:playerId` — the one profile read model

Mini-Card (SOC-01), own profile (SOC-02), other profile (SOC-03) and Fortune (ECO-03) all read this route.

```json
{ "data": {
  "player_id": "string", "username": "string", "is_self": "boolean",
  "character_id": "number|null", "photo_id": "number", "photo_frame_id": "number", "name_frame_id": "number",
  "title": { "id": "number", "name": "string" } ,
  "crew": { "id": "string", "tag": "string", "name": "string" },
  "level": { "level": "number", "level_target": "number", "total_xp": "number", "current_base_xp": "number", "fill": "number", "is_max_level": "boolean" },
  "rank": { "rank_id": "number", "name": "string", "sub_tier": "number", "next_rank_id": "number|null", "next_name": "string|null" },
  "fortune": "number",
  "balances": { "rc": "number", "rg": "number" },
  "rename_cards": "number|null",
  "car": { "car_id": "number|null", "skin_id": "number|null" },
  "live_status": "number",
  "relation": "string|null"
} }
```

```json
{ "data": {
  "player_id": "4829105736", "username": "Habeeb01", "is_self": true,
  "character_id": 1, "photo_id": 4, "photo_frame_id": 7, "name_frame_id": 2,
  "title": { "id": 13, "name": "Al-Amir" },
  "crew": { "id": "6717c0…", "tag": "DKNG", "name": "Desert Kings" },
  "level": { "level": 27, "level_target": 37800, "total_xp": 36400, "current_base_xp": 35100, "fill": 0.48, "is_max_level": false },
  "rank": { "rank_id": 5, "name": "Saqr", "sub_tier": 3, "next_rank_id": 4, "next_name": "Fursan" },
  "fortune": 18420,
  "balances": { "rc": 2450, "rg": 160 },
  "rename_cards": 1,
  "car": { "car_id": 5, "skin_id": 9 },
  "live_status": 1,
  "relation": null
} }
```

- `player_id` is the existing random 10-digit `playerId` (no prefix, no new field). `username` is the one unique Username (`firstName`); there is no Display Name.
- `title` and `crew` are `null` when none is equipped / no crew. `rank.sub_tier` 1–3 (0 = none); rank 6 = Salik … 1 = Sultan X; `next_*` null at Sultan X.
- `level` uses the M08 curve (100 × N, L50 cap): into level = `total_xp − current_base_xp`, cost = `level_target − current_base_xp`.
- **`fortune`** = lifetime RC earned: the sum of the ledger's RC credits from `match`, `mission`, `daily_bonus`, `club_challenge`, `milestone`, `cup` (+ legacy `reward`). Spending never lowers it; refunds and admin corrections do not count. Public on every profile.
- **`balances` is `null` on another Captain's profile** (owner-only RC/RG).
- **`rename_cards`** (Handoff_Profile_Card_Shell_2026-10-26, the gold badge on the SOC-02a **Aa** icon) = Rename Cards held: the free card every account starts with (Authentication #17) + every Rename Card (`RNC-*`) granted or owed (Player Level 12, prizes, support) − renames made (old Usernames in the name history), never below 0. **`null` on another Captain's profile.** The rename itself and the inventory item are M21; until then the count is read from those records.
- `car` = the car selected in the Garage (Player Profile #7, 2026-10-24: the car the Captain races with).
- **`relation`** (PC2, Friend R10, 2026-11-06) = your relation to this Captain, for the SOC-01 Mini-Card Add friend button: `none` → Add friend · `pending_out` → Pending · `pending_in` → Accept / Reject · `friends` → Friends · `blocked` → you blocked them. **`null` on your own profile** (no button). These are the same values as `relation` in M10 search and Recent Players. A Captain who blocked you never gets here (404, below).
- No Creator badge, no stats, no BP tier on the profile.

**Profile unavailable (SOC-04):** an unknown, malformed (not 10 digits), suspended or deleted id → **404** `{ "code": "PROFILE_UNAVAILABLE", "message": "Profile unavailable · This profile can't be shown to you." }`. A Captain who blocked you (M10) gets the same response, on the profile and on their Match History (§3).

## 2. `GET /profile/:playerId/stats?mode=duel|elimination&season=<id>|all`

Public, read-only Statistics (any Captain may open another Captain's stats). Ranked (matchmaking) matches only: Custom Rooms and Training never count. `season` = a `season_calendar` id from `/config/client` `seasons.list` (window = that season's Riyadh months, by match start); omit or `all` = All-Time.

```json
{ "data": { "mode": "duel", "season": 1, "matches": 52, "wins": 25, "win_rate": 48,
  "top3_rate": null, "positions": null,
  "streak_current": 2, "streak_best": 5, "high_score": 8000, "longest_drift_s": 52.0,
  "seasons": [ { "season_id": 3, "name": null, "current": true }, { "season_id": 1, "name": null, "current": false } ] } }
```

```json
{ "data": { "mode": "elimination", "season": null, "matches": 26, "wins": 6, "win_rate": 23,
  "top3_rate": 62, "positions": [ { "position": 1, "count": 6 }, { "position": 2, "count": 6 }, { "position": 3, "count": 4 }, { "position": 4, "count": 4 }, { "position": 5, "count": 6 } ],
  "streak_current": 1, "streak_best": 3, "high_score": 18000, "longest_drift_s": 45.0 } }
```

- `seasons` (SOC-06d list, Handoff_Profile_Stats_2026-10-24 #3): the current season, then every past season this Captain played a ranked match in (either mode), newest first; empty before Season 1. `name` stays null until season names are decided (show `SEASON [N]`). The client adds ALL-TIME last.
- No loss count anywhere (Stats & History #3). `win_rate` / `top3_rate` are whole percent.
- A quit/disconnect counts as a played, non-won match; `positions` count finished matches only.
- `streak_current` (live) and `streak_best` (All-Time) ignore `season`. A win adds 1; a loss or a quit ends the streak (a draw keeps it per the 2026-10-22 decision, but settle rows have no draw flag yet).
- `high_score` = best match drift points (wins and losses); `longest_drift_s` = longest single drift, one decimal.
- Any other query field → 400 (the client never sends stats).

## 3. Match History

Two routes return the same response:

- `GET /profile/history?mode=duel|elimination|club&source=matchmaking|custom` returns the caller's own history, opened from the own profile. There is no player id query parameter (sending `playerId` returns 400).
- **`GET /profile/:playerId/history?mode=…&source=…`** (PC2, Stats & History #7, GDD 2026-11-06) returns any Captain's history, read-only, opened from that Captain's profile (menu: Profile · Statistics · Match History). It has the same tabs, source filter and 7 columns, **including RXP and RC**. Your own Player ID also works and returns your own rows.
  - **404 `PROFILE_UNAVAILABLE`** (same body as §1, SOC-04) when the id is unknown, malformed, suspended or deleted, or **that Captain blocked you**.
  - An unknown `mode` or any other query field returns 400.

Both return the last **50** matches (Drift Club: 50 sessions), newest first. Default `source` = `matchmaking`.

```json
{ "data": { "mode": "elimination", "source": "matchmaking", "rows": [
  { "match_id": "string", "started_at": "2026-08-03T17:58:00.000Z", "result": "win", "position": 1, "players": 5, "last_place": false,
    "drift_pts": 18000, "longest_s": 45, "peak_speed": 173, "rxp": 62, "rc": 22, "friendly": false, "session_min": null },
  { "match_id": "string", "started_at": "2026-08-03T15:50:00.000Z", "result": "abandoned", "position": null, "players": null, "last_place": false,
    "drift_pts": null, "longest_s": null, "peak_speed": null, "rxp": -30, "rc": null, "friendly": false, "session_min": null }
] } }
```

- `result`: `win` (gold, WIN) · `loss` (Drift Duel) · `place` (show `position / players`) · `abandoned` ("Match Abandoned", RXP penalty only, "No score recorded") · `session` (Drift Club summary, show `session_min`).
- `last_place` → dark-red row. `rxp` / `rc` `null` → "—". `started_at` is UTC; show it in device time.
- `draw` (BF71): a Drift Duel with no winner shows DRAW (`result` stays `win`). `voided` (BF84, Statistics & History #13): this Captain's result was voided, after or before it was paid: show a grey NOT COUNTED and "No points or rewards" in place of the numbers (all 0); `result` stays as it was for older builds. The other Captain's row already reads as the corrected WIN (BF73).
- `source=custom`: every row is `friendly: true` with `rxp`/`rc` null → one muted FRIENDLY tag.
- Drift Club: one row per club match = session; points and RC add up, longest drift / peak speed are the session best, no RXP.
- **Replays stay owner-only:** `GET /replays/:matchId` returns 404 `REPLAY_NOT_FOUND` for a match you didn't play. Don't show the Replay button on another Captain's rows.

## 4. Legacy routes (deprecated, still served)

- `GET /inventory/profile/:playerId` — unchanged; replaced by `GET /profile/:playerId`.
- `GET /match-player-data/user-stats` — now the same calculator and the same ranked-only rows as §2 (it used to count Custom Rooms too). `season` is ignored (All-Time).
- `GET /match-player-data/user` — **another player's `playerId` returns 403 `HISTORY_OWNER_ONLY`**. Your own id or none works as before. For another Captain's history, use `GET /profile/:playerId/history` (§3).
- `user.service` single profile card (friend sockets) now uses the same builder as the batch cards (same fields).

## 5. Username change with a Rename Card (STO-27)

`POST /profile/rename` (Bearer) — Authentication #17–18. One Rename Card changes the Username, no cooldown; every account starts with 1 free card (`rename_cards`).

Body: `{ "username": "string" }` (trimmed, inner spaces collapsed to one).

Rules, checked in this order:

| Status | `code` | When |
|---|---|---|
| 400 | `USERNAME_UNCHANGED` | same as the current Username (also a generated `Guest#…` / `Player#…` name sent back as is) |
| 400 | `USERNAME_INVALID` | not 3–30 letters (Arabic script included), numbers, single spaces |
| 400 | `USERNAME_BLOCKED` | the name holds a word on the strong-word list (Chat System #9: the same `chat_filter` list as chat and Crew names; Arabic + English, look-alike digits and repeated letters caught). Checked before "taken"; **no Rename Card is used**. Message (GDD text, Authentication #17 / INV-07): `This name isn't allowed. Try another one.` |
| 409 | `USERNAME_TAKEN` | another player has it now (case ignored) or it is in another player's name history (your own old names are yours) |
| 409 | `NO_RENAME_CARD` | `rename_cards` is 0 |

On success the old name goes to `user_name_history` (reserved to this player; this row uses the card), the friend snapshot updates, and the answer is the `PATCH /user/update` payload plus the cards left:

```json
{ "message": "string", "data": { "id": "string", "first_name": "string", "level": 0, "...": "same fields as PATCH /user/update", "rename_cards": 0 } }
```

**`PATCH /user/update` no longer changes the Username:** the same name is ignored, a different `firstName` returns **409 `RENAME_CARD_REQUIRED`**. Other fields work as before.

## Unity checklist

- [ ] Profile service on `SxBackend`: `GET /profile/:playerId`, `/profile/:playerId/stats`, `/profile/history`, `/profile/:playerId/history`; 404 `PROFILE_UNAVAILABLE` → SOC-04.
- [ ] Mini-Card, own/other profile, Fortune chip and ECO-03c read only this model; RC/RG chips only when `is_self`.
- [ ] Own profile: **Aa** badge = `rename_cards`; no Aa, pencil or copy on another Captain's profile.
- [ ] Mini-Card / other profile: Add friend button state from `relation` (hide it when `null`). After a send, accept, remove or block, refetch the profile or use the 409 body's `relation` (M10 §6).
- [ ] Statistics season dropdown from `/config/client` `seasons.list` (ids ≤ `current_season_id`) + All-Time.
- [ ] Match History on another Captain's profile (PC2): add the Match History entry and read `GET /profile/:playerId/history` with the same tabs, source filter and columns as your own. Read-only: no Replay button on those rows. 404 `PROFILE_UNAVAILABLE` → SOC-04.
- [ ] Stop calling `/match-player-data/user` with another player's id.
- [ ] Aa opens STO-27; Use 1 Rename Card calls `POST /profile/rename`; map the codes above to the rule line; on success apply `data` like the profile update (lobby name, session, Vivox) and reload the profile.
- [ ] Stop sending `firstName` on `PATCH /user/update`.

## Username strong-word check (Chat System #9, Ashish 2026-12-18)
- A Username is checked against the same strong-word list as chat (`chat_filter`, one list, no second list) when it is created or changed. The chat filter itself still checks chat messages only; the Offensive Username report stays.
- `POST /profile/rename` and `GET /profile/names/available` return `USERNAME_BLOCKED` (400 / `code`). The check runs after the rules and before "taken" and before the Rename Card is touched. `POST /profile/names/switch` also returns `USERNAME_BLOCKED` (400) when the asked name holds a strong word (an old name taken back directly): no switch, nothing written to the name history, no card. An older saved name that holds a strong word is also not listed in My names; it stays reserved. Existing names stay as they are.
- Sign-up: if the Google / Apple first name holds a strong word, the account gets a generated `Player#` + 7 digits name instead (Authentication #21). Guest `Guest#…` names and the `#` + 4-digit suffix are never checked.
- Admin and moderation paths (Support rename / Remove Username) are unchanged.
