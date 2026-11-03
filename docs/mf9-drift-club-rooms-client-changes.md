# MF9 · Drift Club rooms (GDD 2026-10-31): client changes

Drift Club #15–17, #32, #50–66; Room System #13, #19, #21, #24–26; Lobby Config R1; Friend System #18.

## 1. Room length (Lobby Config)

`lobby.club.room_min` (default 60, 1–240). Versions stored before MF9 read as 60, so no migration. Edited on the admin Lobby Config form ("Room length (min)").

## 2. Room timer on the match (`GET /matches/:id/club`)

New fields on the club view:

| Field | Type | Meaning |
|---|---|---|
| `room_ends_at` | number \| null | ms; the room closes for everyone (null = a room from before MF9, no timer) |
| `room_s` | number | room length, s |
| `last_join_s` | number | 300: last 5 min, no new Captains, no Car Grab, invites / friend Join off |
| `last_challenge_s` | number | 180: last 3 min, no challenge invite, no Host start |
| `invite_s` | number | 10: the LIVE CHALLENGE invite rings this long before each challenge |

- Auto rooms count from creation, Custom rooms from the Host's Start. The Host cannot extend it.
- Every match record of the room ends at `room_ends_at` (the deadline marks everyone still inside `finished`), so the room settles at 0:00. `MatchResult.club.room_ended` is `true` when the visit ran to the room's end: show **PST-12b ROOM TIME ENDED** (Auto) instead of PST-12.
- `POST /matches/tickets` into a Drift Club room with ≤ 5 min left: **409 `CLUB_ROOM_ENDING`** (new Captain and reconnect alike, #61 / #65). Auto: pick a new Fusion session (new room). Custom: back to the room list.
- No Car Grab slot starts in the last 5 min (the candidate runs as a normal challenge slot).

## 3. Challenge invite (Drift Club #15–17, #32, #50–53)

Slot views (`slots[]` and the result view) gain:

| Field | Type | Meaning |
|---|---|---|
| `invite_at` | number | ms; = `starts_at` − 10 s |
| `invitable` | boolean | false in Custom rooms, for a Car Grab, and when the invite falls in the last 3 min |
| `accepted` | boolean | this Captain accepted (and has not left the car since) |
| `accepted_count` | number | Captains who accepted so far |

- **`POST /matches/:id/club/slots/:slot/accept`** (match ticket) inside `[invite_at, starts_at + 2 s)` → `{ slot, accepted: true, accepted_count, starts_at }`. Idempotent.
  - 409 `CLUB_INVITE_CLOSED`: outside the window, last 3 min, a Car Grab slot, or a Custom room.
  - 409 `CLUB_INVITE_DRIVERS_ONLY`: the Captain sits in a passenger seat.
  - X or no answer: no call (not in that challenge, "running · not joined").
- Only accepted Captains who are still in the room at the end are ranked; RC only when ≥ 2 of them took part (`result.humans`). `result.entered` = accepted and took part.
- **Exit Car during a challenge is allowed** (#32 changed): `POST …/club/car` `exit` (or a Ride) between `invite_at` and `ends_at` takes an accepted Captain out of that challenge (no prize).
- Custom rooms: `POST /custom-rooms/:id/club/challenge` now sends the 10 s invite first: `club.challenge` gains `invite_at` = the Start press **+ 2 s** delivery lead (`CLUB_INVITE_LEAD_MS`, so every member has the challenge before the ring and gets the full 10 s); `started_at` = `invite_at` + 10 s; `ends_at` = `started_at` + challenge length; `next_at` = `ends_at` + 60 s. No RC (unchanged). Show the card only while server time is in `[invite_at, started_at)`.
  - Last 3 min: **409 `ROOM_ENDS_SOON`** (`ends_at` in the body) → HUD-15b. Judged at `invite_at` (as Auto `invitable`), so a START with ≤ 3:02 left is already refused.
  - The Host's own cooldown: use `club.challenge.next_at`, not a local timer (it moved 2 s with the lead).

## 4. Custom Drift Club rooms

- `RoomView.club` gains `room_s` (ROOM-06i ROOM TIME chip, ROOM-02c note) and `ends_at` (ms after Start; null in the lobby).
- `GET /custom-rooms?mode=drift_club`: started rooms stay listed (late join) with `ends_at` (TIME LEFT, ROOM-01b) until the last 5 min, then hidden. Every row has `ends_at` (null for timed modes / lobby).
- `GET /custom-rooms/friends` rows and the `custom-room:invite:received` invite gain `ends_at` / `room_ends_at` (friend Join and ROOM-05c show time left).
- Last 5 min: join, friend Join and invite → **409 `ROOM_ENDING`**; open invites expire with `custom-room:invite:ended` reason **`ending`**.
- 0:00: the room closes with `custom-room:closed` reason **`time_ended`** → "Room time ended · Friendly room, no rewards" + the room list (ROOM-01c / HUD-13ze).
- `custom-room:update` with `event: "club_challenge"` now also carries `challenge`: the new `club.challenge`, same shape and names as the room view (below). Patch the room's challenge at once (the card can open on time), then re-read as before. Other events have no `challenge` key; an older server sends none, so keep the re-read.
- `custom-room:invite:received` → `invite.server_time` (ms at send): the invitee's clock offset for the 2 min timer (ROOM-05a/05c), since an invitee in the garage has no room read yet.
- `server_time` on `GET /custom-rooms/:id` (and every room answer), `GET /custom-rooms` and `GET /matches/:id/club` is now stamped right before the answer, after the server's own reads, so `server_time − receive time` no longer lags by the server's work.

`custom-room:update` (`club_challenge`):

```json
{
  "room_id": "string",
  "rev": "number",
  "event": "string",
  "actor": "string | null",
  "challenge": {
    "challenge_id": "string",
    "invite_at": "number",
    "started_at": "number",
    "ends_at": "number",
    "next_at": "number"
  }
}
```

```json
{
  "room_id": "4302",
  "rev": 14,
  "event": "club_challenge",
  "actor": "6720f1c2a9b8c7d6e5f40312",
  "challenge": {
    "challenge_id": "CH-02",
    "invite_at": 1793865602000,
    "started_at": 1793865612000,
    "ends_at": 1793865672000,
    "next_at": 1793865732000
  }
}
```

## 4a. Room list: All tab (Room System #12/#13, ROOM-01a)

- **`GET /custom-rooms?mode=all`**: every live mode (Drift Duel, Elimination, Drift Club) in one list. Each mode keeps its own rule: timed rooms while waiting with a free slot; Drift Club rooms also after Start, until the last 5 min. One sort for the whole list (most open slots first, then newest) and one limit (50).
- `data.mode` = `"all"`; each row keeps its own `mode` (MODE column). Rows are the same shape as the mode tabs.
- TIME LEFT shows on the All and the Drift Club tab: clock + time left from `ends_at` on a started Drift Club row; a dim "—" when `ends_at` is null.
- The list opens on All. `mode=drift_duel|elimination|drift_club` answer as before (old builds); Royal Chase / DHC tabs stay Locked (no call, their codes → 400). A server without this change answers `mode=all` with 400.

## 4b. Missions: no credit from Custom Rooms (Room System R2)

The legacy settle (`PATCH /match-player-data/update`) no longer moves missions for a Custom Room: a row with `room_type` 1 (created) or 2 (joined), or `isPrivateRoom: true`, gets no mission progress, no auto-claimed mission reward and an empty `missionPopUp`. Online rooms and Training are unchanged. The server settle (G06) already paid nothing for `room_kind: custom`. XP / coins / achievements on that legacy route are not changed here (open item for Nischay).

## 5. Recent Players (Friend #18)

`GET /friends/recent` rows no longer send `met_at` (no "2H AGO"); order stays newest first; `mode` stays.

## Unity checklist

- [ ] ROOM ENDS IN chip on every Club screen from `room_ends_at` − server time; gold ≤ 5:00, red ≤ 1:00; 5-min banner; Pause menu line.
- [ ] Auto room 0:00 → PST-12b (`club.room_ended`); Custom room `time_ended` → ROOM-01c toast + room list.
- [ ] `CLUB_ROOM_ENDING` on a ticket → new room (Auto) / room list (Custom). Master closes the Photon session at 5:00 left.
- [ ] HUD-13b invite card at `invite_at` for drivers (`invitable`), ACCEPT → `…/accept`, HUD-13v STARTING IN 4-3-2-1; X = no call; not accepted → HUD-13x chip.
- [ ] Exit Car: hidden while the HUD-13b invite card shows (user decision 2026-11-02); back on ACCEPT, X or timeout, and stays during the challenge. The server still accepts an exit at any time.
- [ ] Custom room: patch `club.challenge` from the `club_challenge` nudge, then re-read; card in `[invite_at, started_at)`; not-joined chip NEXT and NEXT CHALLENGE from `next_at`.
- [ ] Invite card timer offset from `invite.server_time`; room / club clock offset from `server_time` (stamped at answer time).
- [ ] HUD-15b ROOM ENDS SOON in the last 3 min (`ROOM_ENDS_SOON`).
- [ ] ROOM-01a opens on All (`mode=all`): MODE column from each row's `mode`; TIME LEFT on All and Drift Club ("—" without `ends_at`).
- [ ] ROOM-01b TIME LEFT, ROOM-02c note, ROOM-05c, ROOM-06i ROOM TIME, friend Join time left; HUD-13zf INVITE greyed in the last 5 min.
- [ ] SOC-09f / ROOM-07a / HUD-13z: last mode only, no time.
