# G08 · Custom Room spectators + match replay: client changes

GDD: Replay & Spectator #1–16, Chat #21, Friend System #31, Room System #33. Screens: SOC-08 (replay viewer), SOC-09 rows (Join / Spectate), SOC-19 (spectate a friend's room), HUD-24 / 24b (spectator view), PST-21 (WATCH REPLAY), ROOM-06 (spectator row).

## 1. Spectators (Replay #6–10)

- Friends of **any player** in the room may watch its **running** match (state `starting` or `live`); up to **5**, apart from the player slots.
- A spectator is a non-playing member of the same Fusion session (`fusion_session` in the room view). **No match ticket**: `POST /matches/tickets` answers 403 `NOT_MEMBER`.
- Voice muted, no text, no Emoji sending (they still see emojis). The server only stores the slot; the client enforces the rest.
- One room at a time. Joining, creating or watching another room ends the current watch.
- A player of the room cannot also watch it. A Captain the host removed cannot watch it.
- A Drift Club room in its last 5 min takes no new spectators (`ROOM_ENDING`; its Fusion session is closed to newcomers).
- While watching, read `GET /custom-rooms/:id` every **10 s**. A spectator silent for 60 s loses the slot (placeholder).
- The watch ends when the match ends (the room goes back to its lobby) or the room closes.

### Routes

| Route | Body | Answer |
|---|---|---|
| `POST /custom-rooms/:id/spectate` | – | `{ data: RoomView }` |
| `POST /custom-rooms/friends/spectate` | `{ player_id }` (the friend) | `{ data: RoomView }` |
| `POST /custom-rooms/:id/spectate/leave` | – | `{ data: { left: boolean } }` |

Errors (`code`): `NOT_FRIEND` 403, `ROOM_NOT_LIVE` 409, `SPECTATORS_FULL` 409 (+ `cap`), `ALREADY_PLAYER` 409, `ALREADY_IN_ROOM` 409 (+ `room_id`), `KICKED` 409, `ROOM_ENDING` 409, `ROOM_NOT_FOUND` 404, `PLAYER_NOT_FOUND` 404, `ROOM_BUSY` 409.

### `RoomView.spectators` (changed)

```json
{ "count": "number", "cap": "number", "me": "boolean" }
```
```json
{ "count": 3, "cap": 5, "me": true }
```
`me: true` = the viewer is a spectator (HUD-24). Spectators also get `custom-room:update` nudges (new `event: "spectator"` when the spectator list changes).

### New socket event `custom-room:spectate:ended`

```json
{ "room_id": "string", "reason": "string" }
```
```json
{ "room_id": "4821", "reason": "match_over" }
```
`reason`: `match_over` | `closed` | `silent` | `left`.

## 2. Friend rows (SOC-09, Mini-Card)

`GET /custom-rooms/friends` rows gain `action` and `spectators`:

```json
{ "player_id": "string", "action": "string", "spectators": { "count": "number", "cap": "number" },
  "room_id": "string", "mode": "string", "players": "number", "capacity": "number", "state": "string", "ends_at": "number|null" }
```
```json
{ "player_id": "7052202430", "action": "spectate", "spectators": { "count": 1, "cap": 5 },
  "room_id": "4726", "mode": "elimination", "players": 5, "capacity": 5, "state": "live", "ends_at": null }
```
- `join`: the friend is in a public room a Join can enter now (Friend R31): `POST /custom-rooms/friends/join`.
- `spectate`: the friend plays a running Custom Room match: `POST /custom-rooms/friends/spectate`. When `count == cap`, show SOC-19b (full).
- Rooms the caller is in are not listed.

## 3. Replay (Replay #1–5, SOC-08, PST-21)

`GET /replays/:matchId`: the caller's own match, from the telemetry the match already stores (20 Hz state samples, no video).

- **Modes at launch:** Drift Duel and Elimination, Auto and Custom Room.
- **Refused** with 409 `REPLAY_NOT_AVAILABLE` and `reason`:
  - `mode`: Training or Drift Club;
  - `held`;
  - `not_counted`: voided;
  - `not_ready`: not settled yet.
- A match that is not yours: 404 `REPLAY_NOT_FOUND`.
- A match you quit or disconnected from **has** a replay, up to where you left (GDD 2026-11-05).
- `state: "gone"` (SOC-08c): the match ended more than 30 days ago, or it left your last 50 of that mode and source, whichever comes first.

```json
{ "match_id": "string", "mode": "string", "friendly": "boolean", "started_at": "number|null", "tick_hz": "number",
  "state": "string", "ticks": "number",
  "cars": [ { "slot": "number", "player_id": "string", "username": "string", "me": "boolean", "bot": "boolean",
              "car_id": "string|null", "position": "number|null", "drift_pts": "number|null", "t0": "number|null",
              "track": { "px": ["number"], "py": ["number"], "pz": ["number"], "yaw": ["number"], "spd": ["number"], "slip": ["number"], "fl": ["number"] },
              "observed": { "tick": ["number"], "px": ["number"], "pz": ["number"], "yaw": ["number"] } } ] }
```
```json
{ "match_id": "6728c0…", "mode": "drift_duel", "friendly": false, "started_at": 1793790000000, "tick_hz": 20,
  "state": "ok", "ticks": 6012,
  "cars": [ { "slot": 0, "player_id": "1111111111", "username": "Habeeb01", "me": true, "bot": false,
              "car_id": "CAR-002", "position": 1, "drift_pts": 18240, "t0": 12,
              "track": { "px": [10230, 10251], "py": [512, 512], "pz": [-4410, -4402], "yaw": [9000, 9012], "spd": [812, 815], "slip": [310, 322], "fl": [0, 0] },
              "observed": null } ] }
```
- `track`: one value per tick from `t0`. Units: `px` / `py` / `pz` in cm, `yaw` in 0.01°, `spd` in 0.1 km/h, `slip` in 0.1°. In `fl`, bit 32 = inactive (hide the car).
- **Bots** have no telemetry of their own. `observed` holds the other clients' views (px / pz / yaw) when they sent any, otherwise it is `null` and the bot is hidden. The client sends each AI car's view about 4 times a second in the telemetry batch's `observed[]` (bot slots only; the anti-cheat cross-check skips slots without telemetry).
- `drift_pts` and `position` come from the caller's settled standings (`settlement.result.standings`), so bots carry the same server points and place as on the result screen; `null` only when the match has no standings yet.

### Replay fidelity channels (2026-11-06)
- `track` also carries `vx`, `vy`, `vz` (cm/s), `thr`, `brk` (0–100), `str` (−100…100) and `hb` (0/1) per tick — the values the race already uploads. The viewer uses them to steer / spin the wheels, light the brakes and lean the body. A gap between batches holds the last sample (like the other channels).
- Payload: 14 int arrays per car (about 150–200 KB of JSON for a 2-minute Duel, fetched once per WATCH REPLAY).

### GDD sync 2026-11-05 (Replay #2, #3, #6)
- **Left / quit matches have a replay** (up to where the player left): `REPLAY_NOT_AVAILABLE` no longer has `reason: left`; reasons are `mode`, `held`, `not_counted`, `not_ready`.
- **30-day window** (Replay #2): `state: gone` also when the match ended (or started, when the end is unknown) more than 30 days ago, whichever of 30 days / last 50 ends first. SOC-08c copy: "Replays are kept for 30 days."
- **Custom Room results included** (Replay #3): nothing changes on the server (custom matches were already in the last-50 source `custom`); PST-13 shows WATCH REPLAY.
- **Drift Club rooms cannot be spectated** (Replay #6): `POST /custom-rooms/:id/spectate` → **409 `ROOM_NOT_SPECTATABLE`** for a Drift Club room; `GET /custom-rooms/friends` never returns `action: spectate` for one (a public club room still gives `join` until its last 5 min).

## Unity checklist

- [ ] SOC-09 friend rows: JOIN for `action: join`, SPECTATE for `action: spectate`; SOC-19b when full.
- [ ] Spectate join: `POST …/spectate`, then join `fusion_session` without spawning a car and without a ticket. Poll the room every 10 s. On `custom-room:spectate:ended` or `custom-room:closed`, leave the session.
- [ ] HUD-24 / 24b: picker / follow / ◀ ▶ / WATCHING / auto-switch; voice muted; Emoji button hidden; "N of 5 spectators".
- [ ] ROOM-06 spectator row from `spectators.count / cap`.
- [ ] PST-21 / PST-13 WATCH REPLAY on Duel / Elimination results, Auto and Custom Room. Show it on quit or disconnected matches too; hide it for Training, Drift Club, held and not-counted. It opens SOC-08 from `GET /replays/:matchId`.
- [ ] SOC-08c on `state: gone` with the copy "Replays are kept for 30 days."
- [ ] Handle `REPLAY_NOT_AVAILABLE` reasons `mode`, `held`, `not_counted` and `not_ready`; `left` no longer comes.
- [ ] Replay car rig: drive the wheels, brake lights and body lean from `vx/vy/vz`, `thr`, `brk`, `str` and `hb` (one value per tick, like `px`). Show a loader, since the response can be several hundred KB.
- [ ] A quitter's track ends early: hide their car after its last tick, while the others keep driving.
- [ ] Drift Club rooms: never show SPECTATE. On 409 `ROOM_NOT_SPECTATABLE` from `POST …/spectate`, show a refusal message (copy to be confirmed with design).
- [ ] Match History rows of another Captain (PC2, `GET /profile/:playerId/history`): no Replay button, because replays are owner-only.
