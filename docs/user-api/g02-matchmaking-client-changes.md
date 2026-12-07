# G02 Mode select and matchmaking (Auto Room queue) — client changes

Backend branch `gdd-build`. Rules: Room System R1/R3/R27–R32/R34, Lobby Config R1/R3/R4/R5, Game Modes Structure R18/R30/R31/R37, Elimination Scoring R19, Rank Algorithm R3/#30. User decisions 2026-10-27 (`docs/decisions/Decision_G02_Matchmaking_2026-10-27.md` in the workspace): MMR = ladder points; `mmr_band` null = no band; new-player pool counts started ranked Auto matches; PLY-06c uses the GDD copy.

**The queue forms the match.** Drift Duel and Elimination Auto Rooms no longer start from a random Photon join: the client queues, the server picks the Captains (and bots), names the Fusion session, and only those Captains can take a ticket for it. Training, Drift Club and Custom Rooms are unchanged.

## 1. `POST /matchmaking/queue` — start (or restart) the search

Body: `{ "mode": "drift_duel" | "elimination", "car"?: "string" }` (`car` = Garage-selected car key, display only on the rival/versus screens; no car select, Room R34). Any other mode → 400 `MODE_NOT_QUEUED`.

- Refusals (no penalty): 409 `MODE_UNAVAILABLE` (mode off, PLY-03) · 503 `MAINTENANCE` (from the 5-minute warning).
- Queuing again restarts the search (new `queued_at`). A Captain already matched into an open match gets that match back.

Response = `QueueView` (§3).

## 2. `GET /matchmaking/queue` (poll ~2 s) and `DELETE /matchmaking/queue`

- **Poll about every 2 s** while searching or matched (until the match starts). The poll is the heartbeat: a client silent for 15 s is treated as disconnected and dropped — **no queue hold** (Room R31). After a reconnect the poll returns `idle` → show PLY-06c ('Search stopped. Retry to search again.', LEAVE QUEUE / RETRY); RETRY = `POST` again.
- Socket event **`matchmaking:update`** pushes the same `QueueView` on every change (matched, re-queued, removed). Keep polling anyway.
- `DELETE` = CANCEL SEARCH, PLY-05c LEAVE, PLY-03 OK, PLY-06c LEAVE QUEUE. **Never a penalty or cooldown** (GMS R18/R37). If you were matched, the match is cancelled and the other Captains go back to searching.

## 3. `QueueView`

```json
{
  "data": {
    "state": "string",
    "mode": "string|null",
    "queued_at": "number|null",
    "server_time": "number",
    "fill": { "in": "number", "of": "number" },
    "new_player_pool": { "match": "number", "of": "number" },
    "requeued": "boolean",
    "match": {
      "match_id": "string",
      "fusion_session": "string",
      "ai_fill": "number",
      "players": [ { "player_id": "string", "display_name": "string", "level": "number",
                     "rank": { "rank": "string", "sub_tier": "number|null" },
                     "car": "string|null", "you": "boolean" } ]
    },
    "removed": { "code": "string" }
  }
}
```

```json
{
  "data": {
    "state": "matched",
    "mode": "drift_duel",
    "queued_at": 1793095200000,
    "server_time": 1793095212000,
    "fill": null,
    "new_player_pool": { "match": 4, "of": 10 },
    "requeued": false,
    "match": {
      "match_id": "671e2c0f49630e1368d9f9b9",
      "fusion_session": "mm-drift_duel-01JB7ZK3Q8M6N0P2R4S6T8V0W2",
      "ai_fill": 0,
      "players": [
        { "player_id": "4821093317", "display_name": "Falcon", "level": 7,
          "rank": { "rank": "saqr", "sub_tier": 2 }, "car": "CAR-004", "you": true },
        { "player_id": "7710235590", "display_name": "Rashid", "level": 9,
          "rank": { "rank": "saqr", "sub_tier": 3 }, "car": "CAR-011", "you": false }
      ]
    },
    "removed": null
  }
}
```

| `state` | Screen | Notes |
|---|---|---|
| `idle` | Mode Select (or PLY-06c if you were searching) | not queued |
| `searching` | PLY-04a / PLY-07a / PLY-10b–d | IN QUEUE timer = `server_time − queued_at` (never times out); `fill` → 'CAPTAINS n/5' (you + the others searching this mode in your pool, below the match size); `new_player_pool` → 'NEW PLAYER POOL · MATCH n OF m'; `requeued: true` after a matched Captain left before the start |
| `matched` | rival found → PLY-04c / PLY-07c versus → PLY-04d countdown | `players`: humans in queue order, then bots; bots look like Captains (never label them, Room R29) |
| `removed` | PLY-03 'This mode is temporarily unavailable. You have not been matched.' | `removed.code` = `MODE_UNAVAILABLE` or `MAINTENANCE`; OK → `DELETE` |

`fill`, `new_player_pool`, `match`, `removed` are `null` when not applicable (`fill` is set only while searching).

## 4. From matched to the start

1. Join (or create) the Photon/Fusion session named `match.fusion_session`.
2. `POST /matches/tickets` with `room_kind: "auto"`, `mode`, `fusion_session` (unchanged contract).
3. Versus → countdown. **No Leave button during the countdown** (UI rule); a crash there is still a pre-start leave (no penalty).
4. The master calls `POST /matches/:id/start` with `ai_fill` = `match.ai_fill`. The server uses the bots it leased for the match either way (a different count is logged, not refused: the master's AI cars may still be spawning). The roster's bots are the ones shown on the versus screen.
5. If any reserved Captain has no ticket at start, the start answers `status: "cancelled"` (no short start, GMS R37); the others are back to `searching` (`requeued: true`, original `queued_at` kept).

Pre-start leave paths, all no penalty: `DELETE /matchmaking/queue`, or `POST /matches/:id/finish` (`quit`) while the match is still open. A queue-formed match not started within 5 minutes of formation (the same start window as any match) is cancelled and its Captains re-queued (engineering placeholder).

## 5. New refusals on `POST /matches/tickets`

- 409 `QUEUE_REQUIRED`: an auto Drift Duel / Elimination ticket whose `fusion_session` is not a queue-formed match.
- 409 `MATCH_NOT_RESERVED`: the queue formed that match for other Captains.

## 6. Mode Select data (`GET /config/client` → `modes[]`)

New field **`opens_at`** (ISO instant or null): the 'Will open by' timer on a **locked** tile (PLY-02c, Lobby Config R3). Display only; the mode opens when an admin switches it on. `state: "hidden"` → no tile (PLY-02b); `"locked"` → LOCKED overlay with `message`, PLAY becomes LOCKED with no tap action (PLY-02).

## 7. Matching rules (server)

- MMR = ladder points (Salik 0 … Saqr I 200 … Fursan I 1,700 … Ameer I 3,950 … Malik I 6,950 … Sultan X 12,950+). Captains within `lobby.modes.<mode>.mmr_band` of the longest-waiting Captain; `null` = no band.
- New-player pool: Captains with fewer than `new_player_pool_matches` (default 10) **started** ranked Auto matches meet only each other.
- Bot fill: after `bot_fill_wait_s` (default 30 s) the longest-waiting Captain's group starts with bots in the empty slots (Duel: 1 bot; Elimination: 1–4 bots). Bots are shown at that Captain's rank and level.
- Mode switched off / maintenance warning while searching → `removed` (PLY-03). A match already formed or running finishes (graceful drain, LC-R5).
- No talk or chat anywhere in matchmaking (Chat R1–R4): there is no route for it.

## Unity checklist

- [ ] PLY-01: tiles from `GET /config/client` `modes[]` (`state`, `message`, `opens_at`, `ranked`); hidden → no tile; locked → overlay + LOCKED button, no tap.
- [ ] PLAY → `POST /matchmaking/queue` with the Garage car; 409/503 → PLY-03.
- [ ] Poll `GET /matchmaking/queue` every 2 s (and listen to `matchmaking:update`) from search until the match starts; `idle` while searching → PLY-06c.
- [ ] `matched` → join `fusion_session`, take the ticket, versus from `players`; master starts with `ai_fill`.
- [ ] CANCEL SEARCH / PLY-05c LEAVE / PLY-03 OK / LEAVE QUEUE → `DELETE /matchmaking/queue`; no Leave during the countdown.
- [ ] `requeued: true` → back to the search screen (leave the Photon session).
- [ ] Remove the random Photon join for Duel/Elimination Auto Rooms (tickets now need the queue).
