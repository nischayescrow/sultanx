# P1 (part 2): match ticket, lifecycle, telemetry — client changes

Backend branch `gdd-build`, P1 tasks T13, T14, T15. All new endpoints; no existing request or response key changed. The legacy settle routes (`/match-player-data`, `/match-history`) keep working until `AUTHORITY_V2_ENFORCED` is turned on (T30/T31).

Full contract (request/response shapes, telemetry batch, signatures): `contract/sultanx-match.v1.schema.json`. Scoring constants and golden vectors: `contract/scoring.v1.json`, `contract/golden/*.json`. Every response below is wrapped in `{ "data": … }`; errors are `{ "statusCode", "code", "message" }`.

## 1. Flow and headers

```
POST /play-sessions                      → play_session_id          (already live, part 1)
POST /matches/tickets                    → ticket + telemetry_key   (each player)
POST /matches/{match_id}/start           → roster, started_at       (master, at countdown end; first call wins)
POST /matches/{match_id}/telemetry  (×N) → ack {next_seq}           (every ≤ 5 s, 20 Hz samples)
POST /matches/{match_id}/rejoin          → same ticket + resume_tick (within 90 s)
POST /matches/{match_id}/finish          → 202 pending
GET  /matches/{match_id}/result          → MatchResult (pending until settlement, T22)
```

- All calls: `Authorization: Bearer <access>`. `start`, `telemetry`, `rejoin`, `finish` also need `X-Match-Ticket: <ticket>`.
- Training: `mode=training`, `room_kind=solo`, no `fusion_session`, no `start` (live at once). Drift Club: one ticket per shard visit; live at once; call `start` only to read `started_at`.
- Server time only: tick 0 = `started_at`; a tick is 50 ms.

## 2. `POST /matches/tickets`

Body (contract `TicketRequest`; any other key → 400):

```json
{ "request_id": "string (uuid)", "mode": "string", "room_kind": "string", "fusion_session": "string", "room_code": "string", "play_session_id": "string", "car_instance_id": "string", "client_build": "number" }
```

`mode` = `drift_duel` | `elimination` | `drift_club` | `training`; `room_kind` = `auto` | `custom` | `solo`. `fusion_session` is required except for Training; `room_code` (4 digits, no leading 0) for custom rooms. Retry with the **same** `request_id` to get the same ticket.

Schema:

```json
{
  "data": {
    "ticket": "string",
    "telemetry_key": "string",
    "claims": {
      "v": "number", "ticket_id": "string", "match_id": "string", "user_id": "string", "slot": "number",
      "mode": "string", "room_kind": "string", "ranked": "boolean", "progression": "boolean",
      "play_session_id": "string", "issued_at": "number", "expires_at": "number", "server_time": "number",
      "bot_fill_at": "number", "tick_hz": "number", "batch_max_ticks": "number", "observe_hz": "number",
      "duration_s": "number", "windows": [{ "window": "number", "start_tick": "number", "end_tick": "number" }],
      "config": { "snapshot_id": "string", "scoring_v": "number", "rewards_v": "number", "rank_v": "number", "physics_v": "number" }
    }
  }
}
```

`bot_fill_at` and `duration_s` can be `null`. Example:

```json
{
  "data": {
    "ticket": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ2IjoxLC4uLn0.kq3…",
    "telemetry_key": "Hc0m3m8v1yQ0oQe0m8bq6oQwq7d0b1m3xv5a2n9k3sE=",
    "claims": {
      "v": 1, "ticket_id": "01JAB3Q7Z9K2M4N6P8R0S2T4V6", "match_id": "6710f0c2a1b2c3d4e5f60718",
      "user_id": "66f1a2b3c4d5e6f708192a3b", "slot": 1, "mode": "drift_duel", "room_kind": "auto",
      "ranked": true, "progression": true, "play_session_id": "01JAB3P0000000000000000000",
      "issued_at": 1792249200000, "expires_at": 1792250220000, "server_time": 1792249200000,
      "bot_fill_at": 1792249230000, "tick_hz": 20, "batch_max_ticks": 100, "observe_hz": 2,
      "duration_s": 120, "windows": [],
      "config": { "snapshot_id": "cfg_7f3a1c2b9d0e4f51", "scoring_v": 1, "rewards_v": 2, "rank_v": 3, "physics_v": 1 }
    }
  }
}
```

Errors: `400 TICKET_REQUEST_INVALID`, `409 MODE_UNAVAILABLE` (no penalty), `409 PLAY_SESSION_INVALID` (open a new play session), `409 MATCH_FULL`, `409 MATCH_STARTED`, `409 MATCH_MISMATCH` (Fusion session belongs to another mode/room), `409 MATCH_LEFT`.

## 3. `POST /matches/{match_id}/start`

Body: `{ "ai_fill": "number" }` (0–4; auto rooms only, not before `bot_fill_at`). The first call locks the roster; later calls get the same answer. A roster below the mode size (Duel 2, Elimination 5) cancels the match: no rewards.

Schema / example:

```json
{ "data": { "match_id": "string", "status": "string", "started_at": "number", "ends_at": "number", "roster": [{ "slot": "number", "player_id": "string", "display_name": "string", "rank": { "rank": "string", "sub_tier": "number" }, "ai": { "seed": "number", "profile": "string" } }] } }
```

```json
{ "data": { "match_id": "6710f0c2a1b2c3d4e5f60718", "status": "live", "started_at": 1792249230000, "ends_at": 1792249350000,
  "roster": [ { "slot": 0, "player_id": "SX-11907", "display_name": "Rimal", "rank": { "rank": "fursan", "sub_tier": 2 } },
              { "slot": 1, "player_id": "", "display_name": "", "rank": { "rank": "fursan", "sub_tier": 2 }, "ai": { "seed": 918273, "profile": "default" } } ] } }
```

`status` = `live` | `cancelled`; `ends_at` and `sub_tier` can be `null`; `ai` only on slots the master simulates (bot names arrive with T16; never show it in the UI). Errors: `422 AI_FILL_NOT_ALLOWED`, `422 AI_FILL_TOO_EARLY`, `422 AI_FILL_TOO_MANY`.

## 4. `POST /matches/{match_id}/telemetry`

Body = contract `TelemetryBatch` (≤ 64 KB, `Content-Encoding: gzip` allowed). Sign with `telemetry_key`: `sig` = base64 HMAC-SHA256 over the RFC 8785 canonical JSON of the batch without `sig`; `prev_hash` = hex SHA-256 of the previous batch's canonical JSON (with `sig`), `null` for `seq` 0. Every sample array has `tick_count` entries; ticks continue the previous batch exactly (a gap is accepted only after a `rejoin`). At most 5 requests/s per player.

Schema / example:

```json
{ "data": { "accepted": "boolean", "duplicate": "boolean", "next_seq": "number", "server_time": "number" } }
```

```json
{ "data": { "accepted": true, "duplicate": false, "next_seq": 13, "server_time": 1792249290000 } }
```

Resending an accepted batch returns `duplicate: true` (safe retry). Errors: `400 BATCH_INVALID`, `401 BAD_SIGNATURE`, `403 BATCH_FOREIGN`, `409 SEQ_GAP` (body has `next_seq`: resend from there), `409 SEQ_CONFLICT`, `409 CHAIN_BROKEN`, `409 TICK_DISCONTINUITY` (body has `next_tick`), `409 MATCH_NOT_STARTED`, `410 MATCH_CLOSED` (after end + 60 s), `413 BATCH_TOO_LARGE`, `422 TICKS_FROM_FUTURE`, `422 TICKS_OUT_OF_RANGE`, `429 TELEMETRY_RATE_LIMITED`. Signature, chain and time errors are recorded for anti-cheat review.

## 5. `POST /matches/{match_id}/rejoin`

No body. Within 90 s of the last accepted batch: the same ticket and key plus the tick to resume streaming at.

```json
{ "data": { "ticket": "string", "telemetry_key": "string", "claims": { "…": "as in §2" }, "status": "string", "resume_tick": "number", "server_time": "number" } }
```

```json
{ "data": { "ticket": "eyJhbGciOi…", "telemetry_key": "Hc0m3m8v…", "claims": { "slot": 1 }, "status": "live", "resume_tick": 1200, "server_time": 1792249290000 } }
```

Errors: `410 REJOIN_WINDOW_CLOSED` (the player is now disconnected), `410 MATCH_ENDED`, `410 MATCH_LEFT`, `410 MATCH_CANCELLED`.

## 6. `POST /matches/{match_id}/finish` → 202

Body: `{ "exit": "finished" | "quit", "last_seq": "number", "client_summary": { "drift_points": "number", "longest_drift_ms": "number", "peak_drift_speed_dkmh": "number", "best_single_drift": "number", "position": "number" } }` (display values, divergence check only).

```json
{ "data": { "match_id": "string", "status": "string", "exit": "string" } }
```

```json
{ "data": { "match_id": "6710f0c2a1b2c3d4e5f60718", "status": "pending", "exit": "finished" } }
```

`finished` sent more than 5 s before `ends_at` counts as `quit`. Leaving an open lobby (before `start`) frees the slot. Players who never finish are marked `disconnected` at end + 60 s.

## 7. `GET /matches/{match_id}/result`

Contract `MatchResult`. Until settlement (T22) it answers `status: "pending"` (or `"cancelled"`) with zero stats and rewards; show the server values only, never client numbers.

## Unity checklist

- [ ] Request a ticket per player per match with a fresh `request_id` (reuse it on retry); keep `ticket` + `telemetry_key` in memory only.
- [ ] Send `X-Match-Ticket` on start / telemetry / rejoin / finish; `401 TICKET_EXPIRED` → the match is over for this client.
- [ ] Master calls `start` at countdown end with `ai_fill` only after `bot_fill_at`; spawn AI only for roster entries with `ai`; treat `cancelled` as "no match, no penalty".
- [ ] Record 20 Hz samples on match time from tick 0 = `started_at`; batches ≤ 100 ticks every ≤ 5 s; sign + chain exactly as the golden vectors; retry with the same `seq` and handle `SEQ_GAP` / `next_seq`.
- [ ] After a reconnect call `rejoin` within 90 s and resume at `resume_tick`.
- [ ] Send 2 Hz observations of other slots (`observed`) and `hud.points_total` in every batch.
- [ ] Call `finish` at the end (or on quit); drive the result screen only from `GET /matches/{id}/result` (or `match:result`, T22).
