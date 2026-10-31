# G04 Drift Club — client changes

Backend branch `gdd-build`. Rules: GDD Drift Club R1–R20 + Challenges + Activities, Lobby Config (room size, challenge timing, Car Grab config), Achievements R3/R6 (ACH-005/006/007), Currency (Drift Club pays challenge RC only, no Base pay). Builds on G01 (`g01-match-core-client-changes.md`) and G06 (`g06-post-match-client-changes.md`).

**User decisions (2026-10-28):** the server ranks Micro Challenges from telemetry (the client's G01 GDD scorer shows the live standings); the legacy room timer stays; HUD-19 invites go through a Custom Room of that mode; Captains in the room at the challenge end with a value > 0 place.

**Additive only.** Existing routes keep every field. A Drift Club room still uses one `POST /matches/tickets` per visit (`mode: "drift_club"`, `room_kind: "auto"`, `fusion_session` = the Fusion session name), streams telemetry, and leaves with `POST /matches/:id/finish`. Private (custom) club rooms still get no ticket (G05).

## 1. Room clock + slots — `GET /matches/:id/club` (ticket header `x-match-ticket`)

A room starts in free roam. Slot `k` = `roam_s` free roam, then a `challenge_s` challenge: challenge `k` runs `[epoch + roam_s + k × (roam_s + challenge_s), + challenge_s)`. Every `grab.slot_frequency`-th slot (slots 3, 7, 11 … at 4) may be a Car Grab instead; its kind is fixed at `announce_at` (spawn − `announce_lead_s`): public room, ≥ `min_room_players` Captains, a non-empty car stack, inside the active window. Before that `kind` is null.

```json
{
  "data": {
    "room": "string", "public": "boolean", "server_time": "number", "epoch": "number",
    "started_at": "number", "join_tick": "number",
    "challenge_s": "number", "roam_s": "number", "room_size": "number", "humans": "number",
    "prizes_rc": ["number"], "min_humans": "number",
    "grab": { "slot_frequency": "number", "announce_lead_s": "number", "min_room_players": "number", "winner_delay_enabled": "boolean" },
    "rc": { "today": "number", "cap": "number", "capped": "boolean" },
    "slots": [ { "slot": "number", "kind": "string|null", "challenge_id": "string|null", "car": "string|null", "car_index": "number|null",
                 "grab_candidate": "boolean", "announce_at": "number|null", "starts_at": "number", "ends_at": "number", "state": "string|null" } ]
  }
}
```

```json
{
  "data": {
    "room": "Room_MODE5_3f2c", "public": true, "server_time": 1793520000000, "epoch": 1793519880000,
    "started_at": 1793519880000, "join_tick": 2400,
    "challenge_s": 60, "roam_s": 120, "room_size": 8, "humans": 2,
    "prizes_rc": [3, 2, 1], "min_humans": 2,
    "grab": { "slot_frequency": 4, "announce_lead_s": 30, "min_room_players": 4, "winner_delay_enabled": false },
    "rc": { "today": 12, "cap": 30, "capped": false },
    "slots": [
      { "slot": 0, "kind": "challenge", "challenge_id": "CH-01", "car": null, "car_index": null,
        "grab_candidate": false, "announce_at": null, "starts_at": 1793520000000, "ends_at": 1793520060000, "state": "decided" },
      { "slot": 1, "kind": "challenge", "challenge_id": "CH-02", "car": null, "car_index": null,
        "grab_candidate": false, "announce_at": null, "starts_at": 1793520180000, "ends_at": 1793520240000, "state": "decided" }
    ]
  }
}
```

- **`started_at` / `join_tick` (fix for late joins):** a Captain who joins a live room must stream telemetry from `join_tick` (tick n = `started_at` + n × 50 ms), else the server answers `409 TICK_DISCONTINUITY`.
- `slots` = the slot running now (or next, in free roam) and the one after. Re-read at `announce_at` for a grab candidate.
- `challenge_id`: `CH-01` Longest Drift (value = ms), `CH-02` Best Single Drift (value = points). Picked by the server (seeded by room + slot).
- Car Grab `car` is the `club_car_grab.car_stack` entry (`CAR-###`, cycling per room); until M15 maps catalog ids, spawn from the legacy resolved stack at `car_index`.
- A room keeps its clock when it rolls onto a new match record after 8 visits (telemetry slots); the new ticket names the new match.

## 2. Challenge result — `POST /matches/:id/club/slots/:slot` (after `ends_at`)

Ranks and pays once, then every call reads the stored result. `409 CLUB_TOO_EARLY` before the end (`retry_after_ms`); `409 CLUB_PENDING` while telemetry up to the end is still arriving (≤ 8 s; `retry_after_ms`). A Car Grab slot returns `kind: "grab"` with no rows. Nobody in the room at the end → `state: "cancelled"` (HUD-20, DC-R12).

```json
{
  "data": {
    "slot": "number", "kind": "string", "challenge_id": "string|null", "state": "string",
    "starts_at": "number", "ends_at": "number",
    "result": {
      "paid": "boolean", "humans": "number", "entered": "boolean",
      "rows": [ { "position": "number", "display_name": "string", "value": "number", "prize_rc": "number", "granted_rc": "number", "me": "boolean" } ],
      "me": { "position": "number", "value": "number", "prize_rc": "number", "granted_rc": "number", "capped": "boolean", "withheld": "boolean" },
      "rc": { "today": "number", "cap": "number", "capped": "boolean" }
    }
  }
}
```

```json
{
  "data": {
    "slot": 0, "kind": "challenge", "challenge_id": "CH-01", "state": "settled",
    "starts_at": 1793520000000, "ends_at": 1793520060000,
    "result": {
      "paid": true, "humans": 4, "entered": true,
      "rows": [
        { "position": 1, "display_name": "Kafu_88", "value": 6200, "prize_rc": 3, "granted_rc": 3, "me": false },
        { "position": 2, "display_name": "Habeeb01", "value": 4800, "prize_rc": 2, "granted_rc": 2, "me": true },
        { "position": 3, "display_name": "LailaRacer", "value": 4100, "prize_rc": 1, "granted_rc": 1, "me": false }
      ],
      "me": { "position": 2, "value": 4800, "prize_rc": 2, "granted_rc": 2, "capped": false, "withheld": false },
      "rc": { "today": 14, "cap": 30, "capped": false }
    }
  }
}
```

- Placed = in the room at the end with a value > 0. Ties share the higher prize, the next place is skipped (1, 1, 3).
- `paid` = public room and ≥ 2 humans at the end. `prize_rc` is 0 otherwise. `granted_rc` is after the 30 RC/day cap (partial credit, `capped`) and the Prosperity Index. The client never reports RC.
- `me` is null when the Captain did not place.
- Anti-cheat runs on every Captain's own telemetry before any RC is paid. A voided Captain does not place (the others move up; their `me` is null). A held Captain places but is not paid: `granted_rc` 0 and `me.withheld` true (only that Captain sees `withheld`; others just see `granted_rc` 0). Show "Prize under review" for `withheld`.
- A room is its Fusion session **and** its clock: if a later room reuses a session name, it gets a new `epoch` and its own slots from 0 (the earlier room's results are never returned).

## 2b. Live standings — `GET /matches/:id/club/slots/:slot/live` (during a challenge)

Display only (HUD-13c), from the telemetry already uploaded (≈ 5 s behind), cached 1 s per room. Show your own row from the local G01 scorer; the result route decides. Only the slot running now (or next, in free roam) and earlier ones: a negative or later slot is 400 `CLUB_BAD_SLOT`.

```json
{ "data": { "slot": "number", "challenge_id": "string|null",
            "rows": [ { "position": "number", "display_name": "string", "value": "number", "prize_rc": "number", "me": "boolean" } ] } }
```

```json
{ "data": { "slot": 0, "challenge_id": "CH-01",
            "rows": [ { "position": 1, "display_name": "Kafu_88", "value": 6200, "prize_rc": 3, "me": false },
                      { "position": 2, "display_name": "Habeeb01", "value": 4800, "prize_rc": 2, "me": true } ] } }
```

## 3. Photo — `POST /matches/:id/club/photo` (HUD-16 SAVE TO DEVICE)

`{ "data": { "counted": "boolean", "session_photos": "number" } }`. Counts ACH-005 in public rooms (one per 2 s).

## 3b. Exit / Enter car and Ride — `POST /matches/:id/club/car` (Drift Club Rules #30–47)

The server confirms every Exit, Enter, Lock and Unlock before the client moves the character (#38).

Body: `{ "action": "enter" | "exit" | "lock" | "unlock", "car": "home:<playerId>" | "grab:<slot>", "passenger"?: boolean }`.

- `home:<playerId>`: a present Captain's own car, by 10-digit Player ID (`PlayerData.BackendUserId` in the room).
- `grab:<slot>`: the Car Grab spawn car of a decided grab slot.

Answer: `{ "data": { "car", "action", "holder": "<playerId>" | "", "driver": "<playerId>" | "", "passenger": "<playerId>" | "", "released": "<car>" | null } }`. `passenger` is new (MF8).

Rules on the server (Redis `club:cars:<room>:<epoch>`, one action at a time per room):

- A Captain holds one key, the last car claimed (#24). Their own car's key is theirs on joining; a spawn car starts open (#22).
- `enter` (driver seat):
  - allowed for a car whose key you hold, or an open car;
  - claiming an open car opens the car you held before (`released`);
  - two Captains at once: the first the server receives wins;
  - the other gets 409 `CLUB_CAR_TAKEN` (someone is in it) or `CLUB_CAR_LOCKED` (held by someone else).
- `enter` with `passenger: true` (Ride, #39–47, MF8):
  - the passenger seat of a car that has a driver; no driver (or you are the driver): 409 `CLUB_RIDE_NO_DRIVER`;
  - one passenger per car: someone else in the seat: 409 `CLUB_SEAT_TAKEN`;
  - no key changes hands, a locked car does not matter, the driver cannot refuse;
  - one seat per Captain: taking it frees any other seat of yours.
- `exit`: always confirmed; frees your seat (driver or passenger). A driver who exits leaves the passenger in the car (#45). Entering another car also frees a seat left without an `exit` call (one seat per Captain).
- A Captain who left the room holds no key and no seat: a car they held is open again (the Car Grab car too, #26), and their own car leaves with them. Back in the room, their own car is theirs again (#28).
- A ticket that already left the room: 410 `MATCH_LEFT`.
- `unlock`: the key holder gives the key up (the car is open).
- `lock`: claims an open car without driving it.
- Otherwise 409 `CLUB_CAR_NOT_HELD`.
- Not a car of the room: 400 `CLUB_CAR_UNKNOWN`.

## 4. `MatchResult` for Drift Club (`GET /matches/:id/result`, socket `match:result`)

A Captain who leaves a live room is settled at once (the room need not empty). `exp`, `lxp`, `rxp` stay zero / null; `rc.base_pay` = 0. `rc.base` = base RC of this visit counted toward the cap, `rc.granted` = RC paid in this visit (already in the wallet; settlement pays nothing more), `rc.cap` / `rc.today`. New block `club` (PST-12):

```json
{
  "club": {
    "public": "boolean", "challenges_played": "number", "won": "number", "second": "number", "third": "number",
    "rc_counted": "number", "rc_granted": "number", "prosperity_index": "number",
    "rc_before": "number", "rc_today": "number", "cap": "number", "time_s": "number", "photos": "number"
  }
}
```

```json
{ "club": { "public": true, "challenges_played": 4, "won": 2, "second": 1, "third": 0, "rc_counted": 8, "rc_granted": 8,
            "prosperity_index": 1, "rc_before": 12, "rc_today": 20, "cap": 30, "time_s": 370, "photos": 1 } }
```

`progress.achievements` (public rooms): ACH-007 drift points of the visit; ACH-006 / ACH-005 show this visit's share (counted live). `progress.missions`: Drift Club SR1–SR4 as before.

## Unity checklist

- [ ] On club go: `GET /matches/:id/club`; drive the HUD-13 cycle from `epoch` / `server_time` (no accept / skip; everyone takes part).
- [ ] Stream club telemetry from `join_tick` (late joins).
- [ ] Live standings (HUD-13c): own row from the G01 GDD scorer (`SxDriftScorer`), the others from `GET …/club/slots/:slot/live`; the result from `POST …/club/slots/:slot` (retry on 409). The server result is final: a Captain the live standings showed may be missing (voided) or unpaid (`me.withheld`).
- [ ] Car Grab (HUD-14) only on a slot with `kind: "grab"`; announce at `announce_at`.
- [ ] Stop the legacy master ranking / XP award (`LiveChallengeManager`), and `microChlWon` in the legacy upload for server-settled rooms.
- [ ] Photo save → `POST …/club/photo`.
- [ ] EXIT CAR / ENTER / LOCK / UNLOCK → `POST …/club/car` first; a 409 stops the action (taken / locked); without an answer the legacy Photon keys decide. When a Captain leaves, show the cars they held as open (the server already treats them so).
- [ ] RIDE (HUD-13m) → `POST …/club/car` `{ action: "enter", passenger: true }` first; seat the Captain only on 200 (409 `CLUB_SEAT_TAKEN` / `CLUB_RIDE_NO_DRIVER` = no seat). The passenger's EXIT CAR sends `exit` with the same car.
- [ ] Leave / time-up → `/finish`, then the G06 post-match with the `club` block (PST-12 → PST-22b → PST-09d).
