# G05 Custom Rooms — client changes

Backend branch `gdd-build`. Rules: Room System R2/R4–R26/R33/R34, Friend System R16/R30/R31, Lobby Config R5/R6, Chat (no voice / stickers / text in room lobbies), Replay R10 (spectator slots), Drift Club R14/R16, Game Modes Structure R17 (zero progression). Boards: canvas 6 ROOM-01…07, ROOM-10 (ROOM-08/09 Majlis retired).

**Custom Rooms now live on the server.** The server makes the Room ID (1000–9999), keeps the players, Host, password, invites and state, and issues the match tickets (`room_kind: "custom"`). Use the Room ID as the Photon session name of the room. The client never checks a password itself any more.

**Zero progression.** Custom tickets carry `progression: false`, `ranked: false`, no bot fill. The settle pays no RC, Base pay, EXP, LXP, RXP, missions, achievements or daily credit, and Match History shows the row under Custom Room with the FRIENDLY tag (M09). The post-match for a custom room is PST-13 (no rewards).

## 1. Routes (all need the access token)

| Route | What |
|---|---|
| `GET /custom-rooms?mode=<mode>` | ROOM-01 list. `mode` = `all` (the All tab, default: every live mode in one list, each row with its own `mode`; see `mf9-drift-club-rooms-client-changes.md` §4a) · `drift_duel` · `elimination` · `drift_club` (other modes → 400; their tabs stay Locked). Poll every `refresh_s` (5 s) while open. |
| `POST /custom-rooms` | ROOM-02 create. Body `{ "mode", "visibility": "public"\|"private", "password"?: "4–8 chars" }`. 201 → `RoomView`. |
| `GET /custom-rooms/mine` | The Captain's active room (`RoomView`) or `null`: 'Return to my room', app restart. |
| `GET /custom-rooms/:id` | ROOM-06 lobby. **Poll every 5 s while in the lobby, and every 10 s inside a Drift Club room**: the read is the presence heartbeat. A player silent for 30 s is dropped (slot freed, Host passed). After a timed match the players get 2 min (post-match) before the rule applies again. |
| `POST /custom-rooms/:id/join` | ROOM-01 Join / ROOM-03. Body `{ "password"?: "string" }` (private rooms). |
| `POST /custom-rooms/:id/leave` | ROOM-06f/g Leave (confirm first, R23). `{ left: boolean }`. |
| `POST /custom-rooms/:id/kick` | ROOM-06c Remove. Body `{ "player_id": "10 digits" }`. Host only, before the start. The player cannot join that room again. |
| `POST /custom-rooms/:id/start` | ROOM-06 Start. Host only. Timed modes need every slot filled; Drift Club starts with 1. |
| `POST /custom-rooms/:id/invites` | ROOM-07 Invite. Body `{ "player_id" }`. Host only; friends or Recent Players; not across a block. |
| `POST /custom-rooms/invites/:inviteId/accept` | ROOM-05a Accept: joins at once, no password (R19). |
| `POST /custom-rooms/invites/:inviteId/decline` | ROOM-05a Decline: the Host's panel shows Declined (R20). |
| `GET /custom-rooms/friends` | Friends waiting in a **public** room you can join now (SOC-09 Join row, Mini-Card 'Join room'). |
| `POST /custom-rooms/friends/join` | Friend R31: body `{ "player_id" }` of the friend; public rooms only. |
| `POST /custom-rooms/:id/club/challenge` | Private Drift Club, Host only: `{ "challenge_id": "CH-01"\|"CH-02" }`. Length = Lobby Config challenge length; next one 60 s after the end (Drift Club R16). No RC. |

`:id` = the 4-digit Room ID (anything else → 400 `ROOM_ID_INVALID`).

## 2. `RoomListView` (ROOM-01 / ROOM-04)

Open rooms only (an open slot and not started; Drift Club rooms stay listed while live), most open slots first, then newest. Private rooms are listed with a lock on Join. An empty `rooms` → ROOM-04a (Create room only).

```json
{ "data": {
  "mode": "string",
  "rooms": [ { "room_id": "string", "mode": "string", "visibility": "string", "players": "number", "capacity": "number",
               "host": { "player_id": "string", "username": "string" }, "state": "string", "created_at": "string" } ],
  "my_room_id": "string|null", "refresh_s": "number", "server_time": "number" } }
```
```json
{ "data": {
  "mode": "elimination",
  "rooms": [ { "room_id": "4127", "mode": "elimination", "visibility": "public", "players": 1, "capacity": 5,
               "host": { "player_id": "8510079110", "username": "Hamad Qasim" }, "state": "waiting", "created_at": "2026-10-29T10:00:00.000Z" } ],
  "my_room_id": null, "refresh_s": 5, "server_time": 1793268000000 } }
```

## 3. `RoomView` (ROOM-06, ROOM-07, ROOM-10)

```json
{ "data": {
  "room_id": "string", "mode": "string", "visibility": "string", "capacity": "number",
  "state": "string", "host_player_id": "string", "is_host": "boolean",
  "players": [ { "player_id": "string", "username": "string", "photo_id": "number", "photo_frame_id": "number",
                 "name_frame_id": "number", "level": "number",
                 "rank": { "rank_id": "number", "name": "string", "sub_tier": "number" }, "crew_tag": "string|null",
                 "crew_emblem_id": "number|null", "host": "boolean", "me": "boolean", "joined_at": "string" } ],
  "start_needs": "number", "can_start": "boolean", "starts_at": "number|null",
  "fusion_session": "string|null", "match_id": "string|null",
  "password": "string|null",
  "invites": [ { "invite_id": "string", "player_id": "string", "state": "string", "expires_at": "string" } ],
  "spectators": { "count": "number", "cap": "number" },
  "club": { "challenge": { "challenge_id": "string", "started_at": "number", "ends_at": "number", "next_at": "number" } },
  "closed_reason": "string|null", "message": "string|null", "rev": "number", "server_time": "number" } }
```

- `state`: `waiting` (lobby) → `starting` (5 s countdown, ROOM-06d; `starts_at` = its end) → `live` (match running; Drift Club: the room) → back to `waiting` when a timed match ends (the room stays for the next match). `closed` rooms answer 404.
- `players[].crew_emblem_id` (BF38, Crew #10): the crew's equipped emblem id, drawn **before** `crew_tag` on ROOM-06 seats (and the Drift Club room); `null` for a crewless Captain (no emblem). Same value as the friend card (FR-810); an older server sends no field: show the tag only.
- `players`: join order; the Host role passes to the longest-joined player when the Host leaves (toast 'X left. You are now the host.' when `is_host` turns true).
- `password`, `invites`: Host only (`null` / `[]` for guests). The ROOM-06 password chip after a host pass reads `password`.
- `invites[].state`: `invited` (timer to `expires_at`, 2 min) · `accepted` · `declined` · `expired` (→ 'Invite again').
- `spectators`: ROOM-10 slots (count stays 0 until G08).
- `club`: Drift Club rooms only (`null` otherwise); `challenge` null until the Host starts one.
- `fusion_session`: set at Start; use it in the match ticket (it is not the Photon session name; the Photon session is `room_id`).

## 4. Match tickets

After Start (state `starting` or `live`), each Captain asks `POST /matches/tickets` with `{ mode, room_kind: "custom", room_code: room_id, fusion_session: <RoomView.fusion_session>, … }`. Refusals: 403 `NOT_MEMBER` (not in the room), 409 `ROOM_STATE` (not started, or an old `fusion_session`). The master's `POST /matches/:id/start` sends `ai_fill: 0` (AI fill → 422). Drift Club custom rooms are open-ended like public ones (late joiners ticket the same `fusion_session`); `GET /matches/:id/club`, `POST …/club/car` and `…/club/photo` now work there too (`public: false`, no RC, DC R14). Private rooms ignore the view's automatic `slots` (that cycle is for public rooms, DC R15) and use the Host's challenge from `RoomView.club` (DC R16).

## 5. Errors (`code`)

| Code | When | Board |
|---|---|---|
| 503 `MAINTENANCE` / 409 `MODE_UNAVAILABLE` | create, join, start, accept (MV-R1, LC-R4) | AppShell maintenance / ROOM-06 closed |
| 409 `ALREADY_IN_ROOM` (+`room_id`) | create / join while in another room (R11) | 'Return to my room' |
| 409 `ROOM_FULL` | join a full room | toast 'Room 4127 just filled.' |
| 409 `ROOM_STARTED` | late join in a timed mode (R26) | toast |
| 400 `PASSWORD_REQUIRED` | private create without a 4–8 password, or join without one | ROOM-02 error / ROOM-03 |
| 403 `WRONG_PASSWORD` (+`tries_left`) | wrong password | ROOM-03 'Wrong password · N tries left' |
| 429 `PASSWORD_COOLDOWN` (+`retry_after_s`) | 5th wrong try, and any try during the 60 s (even the right password) | ROOM-03c 'Try again in 0:42' |
| 409 `HOST_LEFT` | a Host who left tries to come back (R23); the Host's invite to them is refused too | toast (inviter: "This Captain left this room as its host and can't come back.") |
| 409 `KICKED` (+`room_id`) | a removed player tries to join (list, friend join, invite) the same room again (user decision 2026-10-29); the Host's invite to them is refused too | toast |
| 403 `NOT_HOST` / `NOT_MEMBER` | host-only action | — |
| 409 `ROOM_NOT_FULL` (+`players`, `needs`) | Start before every slot is filled | Start disabled |
| 409 `KICK_NOT_ALLOWED` | remove after the start | — |
| 403 `ROOM_PRIVATE` / `NOT_FRIEND` | friend join to a private room / not a friend (R31) | — |
| 403 `INVITE_NOT_ALLOWED` · 409 `INVITEE_OFFLINE` / `INVITEE_BUSY` / `INVITE_PENDING` | invite rules (Friend R30) | ROOM-07 row states |
| 404 `INVITE_NOT_FOUND` · 409 `INVITE_EXPIRED` | accept a gone invite | ROOM-05b |
| 409 `CHALLENGE_COOLDOWN` (+`next_at`) | private challenge too soon | HUD-15 cooldown |

## 6. Socket events

- `custom-room:update` `{ room_id, rev, event, actor }` to every player in the room on any change (`joined`, `left`, `kicked`, `silent`, `host`, `start`, `live`, `lobby`, `invite_expired`, `invite_declined`, `club_challenge`) → re-read `GET /custom-rooms/:id`.
- `custom-room:removed` `{ room_id }` to a removed player → ROOM-04 'The host removed you from room 7390.'
- `custom-room:closed` `{ room_id, reason, message }` (`mode_off` with the admin message → ROOM-06 'This room is closing'; `empty`; `last_left`).
- `custom-room:invite:received` `{ invite: { id, room_id, room_code, mode, mode_type, max_players, players, has_password, expires_at, sender: <FriendCard> } }` → ROOM-05a card (timer from `expires_at`). Its own event name, so the legacy `room:invite:received` card never opens for it; the legacy `room:invite:send` / `room:invite:respond` socket flow is unchanged for the old UI.
- `custom-room:invite:ended` `{ invite_id, room_id, reason: "filled"|"started"|"closed" }` → ROOM-05b.

## 7. Presence

Joining sets `live_status` 4 (public room) / 3 (private room); Start sets 2 (in a match); leaving or a closed room sets 1. Friends lists show these (M10).

## 8. Encounters

Joining a room adds every Captain already in it to both Recent Players lists (Friend R16; M10 `recordEncounter`, metadata `custom_room`).

## Unity checklist

- [ ] ROOM-01: list per mode tab from `GET /custom-rooms?mode=` every 5 s; Locked tabs for Royal Chase / DHC; Join (public) / lock Join (private → ROOM-03); empty → ROOM-04a.
- [ ] ROOM-02: `POST /custom-rooms`; then create the Photon session named `room_id`.
- [ ] ROOM-03: `POST /:id/join` with the password; map `WRONG_PASSWORD` / `PASSWORD_COOLDOWN`; drop the client-side password hash check.
- [ ] ROOM-06: poll `GET /:id` every 5 s + `custom-room:update`; Start → `POST /:id/start`; Remove → `/kick`; Leave → `/leave`; no voice / stickers / text.
- [ ] ROOM-06d: countdown to `starts_at`, then ticket with `fusion_session`, load the race (G03 HUD), post-match PST-13 (FRIENDLY, no rewards).
- [ ] ROOM-06i: Drift Club custom room: Start → load the club scene; keep polling `GET /:id` every 10 s inside; private challenge via `/club/challenge`.
- [ ] ROOM-07: friends (`/friends`) and Recent (`/friends/recent`) rows + `invites[]` states; Invite → `/invites`.
- [ ] ROOM-05: `custom-room:invite:received` card; Accept / Decline routes; `custom-room:invite:ended` / timer → 05b.
- [ ] Mini-Card / SOC-09: 'Invite to room' = `/invites` into your own room; 'Join room' only for friends in `GET /custom-rooms/friends` → `/friends/join`.
- [ ] HUD-19 (G04): create a Custom Room of that mode, then `/invites`.
- [ ] BF38: ROOM-06 seat rows, the Remove-player card and the Drift Club room seats draw the crew emblem (`crew_emblem_id`) before the crew tag; none when `null` or missing.
