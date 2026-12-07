# M10 Friends, Recent Players, Block/Report — client changes

Backend branch `gdd-build`. Rules: GDD Friend System (FINAL, reviewed 2026-10-20) #1–35 (R32–35 toasts, GDD sync 2026-10-26); Player Profile › Mini-Card Actions; Customer Support (report review). Boards: canvas 6 `Friends-Master` (SOC-09a…o, SOC-10a…c), canvas 7 `Set-Master` view `blocked` (SET-13), canvas 1 `Ftu-Master` view `recent` (FTU-11), Admin canvas `ADM-Players-Master` (ADM-18a/b). User decisions 2026-10-26: block works in the GDD direction only; a receiver with 50 incoming requests refuses new ones with a toast code; ADM-18 = queue + case + Dismiss (Suspend / Remove Username → M13 / M21).

All routes need the Bearer token. Every refusal is `{ "statusCode": number, "code": "string", "message": "string" }`: show the toast for `code` (table in §6), not `message`. Player IDs are the 10-digit `playerId`.

## 1. Shared shapes

`FriendCard` (every list row and the search result):

```json
{ "player_id": "string", "username": "string", "photo_id": "number", "photo_frame_id": "number", "name_frame_id": "number",
  "level": "number", "rank": { "rank_id": "number", "name": "string", "sub_tier": "number" }, "crew_tag": "string|null" }
```

```json
{ "player_id": "4829105736", "username": "ZainDrift", "photo_id": 3, "photo_frame_id": 5, "name_frame_id": 3,
  "level": 21, "rank": { "rank_id": 4, "name": "Fursan", "sub_tier": 2 }, "crew_tag": "DKNG" }
```

`relation` (what the Add friend button shows, R10): `none` → Add friend · `pending_out` → Pending · `pending_in` → Accept / Reject · `friends` → Friends · `blocked` → you blocked them (unblock in SET-13).

## 2. Friends suite (SOC-09)

| Route | Board | Returns |
|---|---|---|
| `GET /friends` | 09a/l/m | `{ data: { friends: FriendEntry[], count, cap: 200, online_count, incoming_count } }` |
| `GET /friends/requests` | 09d/n | `{ data: { incoming: Request[], outgoing: Request[], incoming_cap: 50, outgoing_cap: 50 } }` |
| `GET /friends/recent` | 09f | `{ data: RecentEntry[], total }` |
| `GET /friends/search?q=` | 09g/h/i | `{ data: { player: FriendCard, relation } \| null }` |
| `POST /friends/requests` `{ player_id }` | 09h/j | `{ data: { status: "pending"\|"friends", request_id, player_id } }` |
| `POST /friends/requests/:id/accept` | 09d/e/o | `{ data: { player_id } }` |
| `POST /friends/requests/:id/reject` | 09d/e | `{ data: { rejected: true } }` |
| `DELETE /friends/requests/:id` | 09d Cancel | `{ data: { cancelled: true } }` |
| `DELETE /friends/:playerId` | 09c | `{ data: { removed: true } }` |

- **FriendEntry** = `FriendCard` + `{ "online": boolean, "live_status": number }`. Sorted online first, then A–Z (R14). `live_status`: 0 offline · 1 online (In Lobby) · 2 in game · 3 private room · 4 room. The Join / Spectate buttons come with G05/G08.
- `incoming_count` is the Requests tab / Friends icon badge (R7).
- **Request** = `{ "request_id": "string", "player": FriendCard, "created_at": "ISO", "expires_at": "ISO" }` → "expires in N days" (30-day expiry, R8).
- **RecentEntry** = `{ "player": FriendCard, "met_at": "ISO", "mode": { "code": "string|null", "name": "string" } | null, "relation": "string" }` → "Drift Duel · 12 min ago". Last 50 players you shared a match with, last encounter first; a repeat encounter moves them to the top. Friends stay on the list (button "Friends"). Players you blocked are left out. The other player is not told.
- **Search** (R1–R4): exact Username (any case) or exactly 10 digits. No partial search, no online status. `data: null` = "No player found" (09i) — also for yourself and for players who blocked you.
- **Send**: if they had already sent you a request, you become friends at once (`status: "friends"`, R9).
- **Reject is silent** (R6): the sender's Outgoing list keeps showing the request as Pending until it expires, and their Add friend button stays "Pending". Only the rejecter's own devices get an update.
- `GET /recent-player/list`, `GET /friend-req/friends/status` and `GET /friend-req/friend/requests` stay for the old client. `GET /friend-req/friend/remove/:id` now removes accepted friends only (a pending request is cancelled or rejected instead).

## 3. Block (SOC-09k, SOC-10b, SET-13)

| Route | Returns |
|---|---|
| `GET /friends/blocks` | `{ data: FriendCard[] }` (newest first) |
| `POST /friends/blocks` `{ player_id }` | `{ data: { blocked: true } }` (repeat = no-op) |
| `DELETE /friends/blocks/:playerId` | `{ data: { unblocked: boolean } }` — SET-13 Undo = `POST` again |

Effects (R21–R23): the friendship ends; their pending request to you becomes a silent reject; your request to them is withdrawn. The blocked player can no longer find you or send you requests (they get "No player found"), and they leave your Recent Players. Their `GET /profile/<your id>` returns 404 `PROFILE_UNAVAILABLE` (SOC-04, Player Profile #13). Nobody is told. You can still find them (relation `blocked`); Add friend on a player you blocked returns `BLOCKED_BY_YOU`.

## 4. Report (SOC-10)

`POST /reports` `{ "player_id": "string", "reason": "harassment"|"offensive_profile"|"cheating", "surface": "search"|"friend_list"|"recent"|"room"|"match_players"|"post_match"|"leaderboard"|"profile"|"chat"|"crew" }` → `{ "data": { "case_id": "string", "counted": boolean } }`.

Show SOC-10b (Report sent + "Block X too?") on 200; "Block player" there calls `POST /friends/blocks`. A repeat report on the same open case returns 200 with `counted: false` (show the same confirmation). Reports go to a human review queue (ADM-18); nothing happens to the account automatically (R29).

## 5. Socket (`/socket`, unchanged names)

| Event | When | Payload |
|---|---|---|
| `friend:request:received` | someone sends you a request (REST or socket); replayed on connect | unchanged |
| `friend:request:updated` **(new)** | a request you are part of is accepted, cancelled or (on your own devices) rejected | `{ "request_id": "string", "state": "accepted"\|"rejected"\|"cancelled" }` → refetch `GET /friends/requests` |
| `friend:presence:changed` | new friend, removed friend, online/offline | unchanged → refetch `GET /friends` on `totalFriends` changes |
| `friend:list:update` | you were removed or blocked | unchanged → refetch `GET /friends` |

The legacy socket actions `friend:request:send` / `:accept` / `:reject` run the same rules. Changes: reject no longer sends the sender a `message`; send to a player who already asked you makes you friends; every socket refusal keeps `status: 400` (403 = not your request) and now also carries the `code`; refusals with no old i18n key arrive as `message { status: 400, code, message }`.

## 6. Codes → toasts

| Code | HTTP | Board copy |
|---|---|---|
| `PLAYER_NOT_FOUND` | 404 | 09i "No player found" |
| `FRIEND_SELF` | 400 | — (button hidden on your own card) |
| `ALREADY_FRIENDS` | 409 | button "Friends" (body has `relation: "friends"`) |
| `REQUEST_PENDING` | 409 | button "Pending" (body has `relation: "pending_out"`) |
| `FRIEND_CAP` | 409 | 09m "Friend list is full (200). Remove a friend to add more." · on Accept 09o "…Remove a friend to accept this request." |
| `FRIEND_CAP_OTHER` | 409 | R32 "This Captain's friend list is full." |
| `PENDING_OUT_FULL` | 409 | 09n "You have 50 pending requests. Cancel one to send more." |
| `PENDING_IN_FULL` | 409 | R33 "This Captain can't take more requests right now. Try again later." |
| `BLOCKED_BY_YOU` | 409 | R34 "You blocked this Captain. Unblock them in Settings → Blocked Users to add them." — the toast button opens SET-13 |
| `REQUEST_NOT_FOUND` | 404 | request gone (expired / answered): refetch |
| `FRIEND_REQUEST_FORBIDDEN` | 403 | — |
| `NOT_FRIENDS` | 404 | refetch |
| `BLOCK_SELF` / `REPORT_SELF` | 400 | — |

**Repeat Add friend (PC2, Friend R10, 2026-11-06):** a refused repeat `POST /friends/requests` (a double tap, or a stale button) returns the current relation, so the client can fix the button without a refetch:

```json
{ "code": "string", "message": "string", "relation": "string" }
```

```json
{ "code": "REQUEST_PENDING", "message": "Friend request already sent.", "relation": "pending_out" }
```

Only `ALREADY_FRIENDS` (`friends`) and `REQUEST_PENDING` (`pending_out`) carry `relation`; other codes don't. The Mini-Card's starting state comes from `relation` on `GET /profile/:playerId` (M09 §1).

## 7. Admin (ADM-18, Support + Admin roles)

- `GET /reports/admin?status=open|dismissed&reason=&page=&limit=` → `{ data: [{ case_id, reason, reported: { player_id, username }, reports, surfaces[], oldest_at, latest_at, status }], total, open }` (oldest first).
- `GET /reports/admin/:caseId` → `{ data: { case_id, reason, status, reported, reports: [{ reporter, surface, created_at }], oldest_at, latest_at, reviewed_at, note } }`.
- `POST /reports/admin/:caseId/dismiss` `{ note? }` → the case; `CASE_NOT_OPEN` / `CASE_NOT_FOUND`. Audited.
- One open case per reported Captain and reason; each reporter counts once. Chat evidence arrives with M11.

## 8. Data

Migration `20261026050054-m10Friends`: request expiry (+ TTL index; pending requests older than 30 days are removed), Recent Players per player (mirror rows, trim to 50), indexes for `player_blocks`, `report_cases`, `player_reports`.

## Unity checklist

- [ ] Friends service on `SxBackend`: the routes above + `SocketManager.Subscribe` for `friend:request:received`, `friend:request:updated`, `friend:presence:changed`, `friend:list:update`.
- [ ] Tabs Friends · Requests · Recent · Add friend (SOC-09); cap chip from `count`/`cap`, `outgoing.length`/`outgoing_cap`; Requests badge from `incoming_count`.
- [ ] Button states from `relation`; toasts from `code` (§6).
- [ ] On 409 `ALREADY_FRIENDS` / `REQUEST_PENDING`, set the Add friend button from the body's `relation` (no error toast needed for a double tap).
- [ ] Report sheet (SOC-10a) on every Mini-Card, then SOC-10b "Block too?" and the SOC-10c toast.
- [ ] Block on friend / HUD / room / post cards only, not on board / Recent / search cards.
- [ ] SET-13 list + Unblock with Undo.
- [ ] Never send counts or friend lists to the server; it is authoritative.
