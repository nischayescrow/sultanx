# P1 (part 1): remote config, play sessions, wallet ledger, sign-up names — client changes

Backend branch `gdd-build`, P1 tasks T07, T09, T10, T11, T12, T40. All new endpoints; no existing request or response key changed.

## 1. `GET /config/client` (public, no token)

Remote config served by the backend (Handoff D5). Fetch at app launch, every `fetch_interval_s` (300) while running, and on return from background. Send the ETag back as `If-None-Match`; an unchanged config answers `304` with no body.

Query: `build` (int, optional: the client build number, selects the maintenance / update-required row), `lang` (`en` | `ar`, optional, default `en`). Any other query key → 400.

Schema:

```json
{
  "data": {
    "fetch_interval_s": "number",
    "versions": { "scoring": "number", "flags": "number", "lobby": "number", "club_car_grab": "number", "prosperity": "number" },
    "client": {
      "build": "number",
      "update_required": "boolean",
      "under_maintenance": "boolean",
      "upcoming_maintenance": "boolean",
      "message": "string"
    },
    "modes": [
      { "code": "string", "state": "string", "auto": "boolean", "custom": "boolean", "solo": "boolean", "ranked": "boolean", "message": "string" }
    ],
    "club": { "room_size": "number", "challenge_s": "number", "roam_s": "number" },
    "car_grab": {
      "car_stack": ["string"],
      "grab_slot_frequency": "number",
      "announce_lead_s": "number",
      "min_room_players": "number",
      "winner_delay_enabled": "boolean",
      "consolation_reward_enabled": "boolean",
      "active_window": { "from": "string", "to": "string" }
    },
    "prosperity": { "index": "number", "next": { "index": "number", "effective_from": "string" } },
    "flags": { "<flag_name>": "boolean" },
    "scoring": {
      "v": "number", "tick_hz": "number",
      "speed_points": [{ "lo": "number", "hi": "number", "value": "number" }],
      "angle_mult_x2": [{ "lo": "number", "hi": "number", "value": "number" }],
      "break_below_slip_ddeg": "number", "break_below_speed_dkmh": "number",
      "break_above_slip_ddeg": "number", "break_flags": "number"
    }
  }
}
```

`client` is `null` when no `build` is sent or the build has no config row. `modes[].message`, `car_grab.active_window`, `prosperity.next`, `scoring.break_above_slip_ddeg` and the last band's `hi` can be `null`.

Example:

```json
{
  "data": {
    "fetch_interval_s": 300,
    "versions": { "scoring": 1, "flags": 1, "lobby": 1, "club_car_grab": 1, "prosperity": 1 },
    "client": { "build": 42, "update_required": false, "under_maintenance": false, "upcoming_maintenance": false, "message": "" },
    "modes": [
      { "code": "drift_duel", "state": "available", "auto": true, "custom": true, "solo": false, "ranked": true, "message": null },
      { "code": "elimination", "state": "available", "auto": true, "custom": true, "solo": false, "ranked": true, "message": null },
      { "code": "drift_club", "state": "available", "auto": true, "custom": true, "solo": false, "ranked": false, "message": null },
      { "code": "training", "state": "available", "auto": false, "custom": false, "solo": true, "ranked": false, "message": null },
      { "code": "royal_chase", "state": "locked", "auto": false, "custom": false, "solo": false, "ranked": false, "message": null },
      { "code": "dhc_mini", "state": "locked", "auto": false, "custom": false, "solo": false, "ranked": false, "message": null },
      { "code": "dhc_long", "state": "locked", "auto": false, "custom": false, "solo": false, "ranked": false, "message": null }
    ],
    "club": { "room_size": 8, "challenge_s": 60, "roam_s": 120 },
    "car_grab": {
      "car_stack": [],
      "grab_slot_frequency": 4,
      "announce_lead_s": 30,
      "min_room_players": 4,
      "winner_delay_enabled": false,
      "consolation_reward_enabled": false,
      "active_window": null
    },
    "prosperity": { "index": 1, "next": null },
    "flags": {},
    "scoring": {
      "v": 1, "tick_hz": 20,
      "speed_points": [
        { "lo": 0, "hi": 399, "value": 0 }, { "lo": 400, "hi": 599, "value": 20 },
        { "lo": 600, "hi": 1199, "value": 30 }, { "lo": 1200, "hi": 1999, "value": 40 },
        { "lo": 2000, "hi": null, "value": 50 }
      ],
      "angle_mult_x2": [
        { "lo": 0, "hi": 399, "value": 2 }, { "lo": 400, "hi": 599, "value": 3 },
        { "lo": 600, "hi": 799, "value": 4 }, { "lo": 800, "hi": 1000, "value": 5 },
        { "lo": 1001, "hi": 1200, "value": 3 }, { "lo": 1201, "hi": 1800, "value": 2 }
      ],
      "break_below_slip_ddeg": 100, "break_below_speed_dkmh": 400,
      "break_above_slip_ddeg": null, "break_flags": 39
    }
  }
}
```

`modes[].state`: `available` (at least one room kind on), `locked` (show the tile locked with `message`, or the client's own "Temporarily Unavailable" copy when `message` is null), `hidden` (do not show the tile).

When a match ticket is refused because the mode was switched off (from T13), the body is `409 { "statusCode": 409, "code": "MODE_UNAVAILABLE", "mode": "drift_duel", "message": "..." }`. No penalty.

## 2. `POST /play-sessions` (token required)

The win streak counts within a server-owned session (Handoff #3).

Body: `{ "reason": "cold_start" | "resume" }`. No other keys (a device timestamp → 400).

- `cold_start`: on every app process start. Always a new session.
- `resume`: on return from background. Same session if the last activity was less than 30 minutes ago, otherwise a new one.

Schema:

```json
{ "data": { "play_session_id": "string", "resumed": "boolean", "started_at": "number", "server_time": "number", "idle_timeout_s": "number" } }
```

Example:

```json
{ "data": { "play_session_id": "01JAB3P0Q8V6Z2K4M9N1R3T5W7", "resumed": true, "started_at": 1792249200000, "server_time": 1792250900000, "idle_timeout_s": 1800 } }
```

Times are server epoch ms. Send `play_session_id` with match tickets (T13).

## 3. `GET /wallet/balances`, `GET /wallet/ledger` (token required)

`GET /wallet/balances` → `{ "data": { "totalRc": number, "totalRg": number, "totalCoins": number, "totalTickets": number } }` (same shape the server already used internally).

`GET /wallet/ledger?asset=RC|RG|LXP|RXP|BPXP&cursor=<id>&limit=1..100` (newest first; pass `nextCursor` for the next page):

```json
{
  "data": [
    {
      "id": "string", "asset": "string", "direction": "string", "amount": "number",
      "base": "number", "prosperityIndex": "number", "balanceAfter": "number",
      "source": "string", "referenceType": "string", "referenceId": "string",
      "dayKey": "string", "createdAt": "string"
    }
  ],
  "nextCursor": "string"
}
```

```json
{
  "data": [
    {
      "id": "6710f0c2a1b2c3d4e5f60718", "asset": "RC", "direction": "CREDIT", "amount": 19,
      "base": 18, "prosperityIndex": 1.1, "balanceAfter": 1219,
      "source": "match", "referenceType": "match", "referenceId": "6710f0c2a1b2c3d4e5f60700",
      "dayKey": "2026-10-19", "createdAt": "2026-10-19T09:00:00.000Z"
    }
  ],
  "nextCursor": null
}
```

`base`, `prosperityIndex`, `balanceAfter`, `dayKey` can be `null` (older rows; RXP/BPXP have no balance). Display only: every value is decided by the server.

## 4. Sign-up names (AU-R17)

No API change. A new Google or Apple account is named from the provider name: Google `given_name` (else `name`), Apple the `first_name` the client sends on the first Apple sign-in. The name is cut to 16 characters; if taken, `#` + 4 digits is added; with no provider name the account gets `Player#` + 7 digits. Guests keep `Guest#` + 7 digits. Existing accounts are not renamed.

## Unity checklist

- [ ] Call `GET /config/client?build=<versionCode>&lang=<en|ar>` at launch, every 300 s and on resume; send `If-None-Match` and keep the cached copy on `304`.
- [ ] Drive mode tiles from `modes[]` (`available` / `locked` / `hidden`) and show `message` on locked tiles; handle `409 MODE_UNAVAILABLE` with the "not matched, no penalty" popup.
- [ ] Use `scoring` from the config for the HUD (same constants as `contract/scoring.v1.json`).
- [ ] Call `POST /play-sessions` with `cold_start` on app start and `resume` on return from background; keep `play_session_id` in memory for match tickets.
- [ ] Read balances from `GET /wallet/balances`; never compute RC/RG/XP locally.
- [ ] On the first Apple sign-in, send `first_name` (Apple gives it only once). Request the Google `profile` scope so `given_name` is available.
