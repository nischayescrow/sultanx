# BF8 Bot plates, bot skill, queue timings, Drift Club room length — client changes

Backend branch `gdd-build`. Rules: Number Plate Economy #30, Game Modes #39–40, Lobby Config #29, Drift Club #69 (GDD 2026-11-17). Additive only: no field removed or renamed, no migration.

## 1. Bot plates (Number Plate Economy #30)

The server picks a random shop-style plate for every bot when it leases the bot (GCC country, code letter A–Z, 5-digit number 10000–99999; no two alike in one match). It is fixed for the match and the same on every client. Display only: never owned or sold.

- `GET /matchmaking/queue` (and the `matchmaking:update` socket push): every `match.players[]` row has `plate`: the bot's plate, or `null` for a Captain (their car syncs its own plate).
- `POST /matches/:id/start` → `roster[]`: bot slots (those with `ai`) carry `plate`; human slots have no `plate`.
- Bots follow the queue order: the `ai_fill` bots are the last rows of `players`, in slot order (AI spawn id i = the i-th bot).

Schema:

```json
{ "plate": { "country": "string", "code": "string", "number": "string" } }
```

Example (a bot row in `match.players`):

```json
{ "player_id": "7710235590", "display_name": "Player#4546737", "level": 1, "rank": { "rank": "salik", "sub_tier": null }, "car": null, "plate": { "country": "UAE", "code": "G", "number": "42550" }, "you": false }
```

## 2. Queue timings (Lobby Config #29)

New config key `matchmaking` (engineering server config, admin-only edit, reason required). GDD defaults: poll 2 s, silent search 15 s, forming grace 60 s, match start window 300 s, 'Search stopped' 15 s after the countdown. The server uses them for the silent drop, the forming grace and the queue match start window. Every `QueueView` (idle too) now carries what the client times by:

```json
{ "timings": { "poll_s": "number", "silent_s": "number", "search_stopped_s": "number" } }
```

```json
{ "timings": { "poll_s": 2, "silent_s": 15, "search_stopped_s": 15 } }
```

## 3. Bot skill per rank band (Game Modes #40)

New config key `bot_skill` (engineering server config, admin-only edit, reason required): per rank (`salik` … `sultan_x`) the bot trace envelope `{ kmh: [lo, hi], deg: [lo, hi], drift_s: [lo, hi], gap_s: [lo, hi] }`. Defaults = the G01 envelopes. A match uses the version its config snapshot pinned, so a change never moves a running match's bots. The bot trace, the Elimination cuts and the settle all read the same pinned envelope. The canonical scorer is unchanged. No client change: `GET /matches/:id/bot-trace` keeps its shape.

## 4. Drift Club room length on Mode Select (Drift Club #69)

`GET /config/client` → `club.room_min` (number, minutes; Lobby Config room length, default 60). The Mode Select Drift Club card shows it instead of a fixed 60 MIN.

```json
{ "club": { "room_size": 8, "challenge_s": 60, "roam_s": 120, "room_min": 60 } }
```

## 5. Training not counted (PST-11c)

No change: a Training result voided by validation already comes back with `status: "voided"`, `notice: "validation_issue"`, `lxp.granted: 0`, and the session best is not saved. The client shows PST-11c for it.

## Unity checklist

- [x] `QueuePlayer.plate`, `SxRosterEntry.plate`; the AI car paints the server's plate number (`BotPlates.For`, spawn id = bot order).
- [x] `QueueView.timings` → poll interval, lost-connection and 'Search stopped' timers (`MatchmakingSession.Timings`).
- [x] Mode Select Drift Club card reads `club.room_min`.
- [x] PST-11c on `status: "voided"` Training results.
