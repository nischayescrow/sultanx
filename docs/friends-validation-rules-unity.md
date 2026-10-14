# Friends system: backend validation and error rules (for Unity unit tests)

Covers every condition the backend checks for the friends feature:
- friend list
- pending requests (sent and received)
- send, accept and reject a request
- unfriend
- player search
- recent players
- the friend socket events and presence events

Backend code involved: `friend-req`, `recent-player`, `user` (search), and the friend handlers in `socket`.

Checks are listed **in the order the server runs them**. The first one that fails is the error you get.

---

## 1. Enums and limits

| Name | Values |
|---|---|
| Friend request status | `0` Pending · `1` Accepted (friends) · `2` Rejected (not used; a rejected request is deleted) |
| Recent activity | `0` None · `1` Match · `2` Chat |

| Rule | Value |
|---|---|
| Max friends (accepted only; pending requests don't count) | **200** |
| Max recent players returned | 50 (newest first) |
| Max recent players stored per player | 50. Adding one more drops the oldest. |
| Search text | Trimmed and cut to the **first 32 chars** (longer text isn't rejected) |
| Search default page size | `limit=100`, `page=1` |
| `playerId` format | Exactly 10 digits |

---

## 2. Error formats

### HTTP
```json
{ "statusCode": "number", "message": "string", "error": "string" }
```
```json
{ "statusCode": 404, "message": "Friend do not found!", "error": "Not Found" }
```
Every HTTP friend error is **English only**. Success messages are localized (en/ar).

### Socket
Errors are sent to the acting client as a `message` event:
```json
{ "status": "number", "message": "string", "code": "string (only on some errors)" }
```
Acks returned by each event:

| Event | Ack |
|---|---|
| `friend:request:send` | `{ ok: boolean, status: number }` (has a real status on every outcome) |
| `friend:request:accept` / `friend:request:reject` | **Always `{ ok: true }`**, even when the action failed. Read the `message` event for the real result. |
| Payload-validation or rate-limit failure | `{ ok: false }` |
| No socket user | `{ ok: false, status: 401 }` |

`message` texts are localized (en/ar) by i18n key. Assert on `status` and `code`, not the text.

### Applies to every route and event
| Condition | Result |
|---|---|
| No Bearer token, or the token is invalid or expired | HTTP **401** `Unauthorized` |
| Token is valid but the Redis session is gone | HTTP **401** `No active session, please login again!` |
| HTTP rate limit (two global buckets, the "short" one and the "default" one; the backend sets both values in env) | HTTP **429** |
| Socket handshake has no or a bad token, or no session | `message {status:401}`, then the connection is refused |
| Unexpected server failure | HTTP **500** / socket `message {status:500, i18n:SomethingWentWrong}` |
| HTTP request with unknown **body** fields | 400 (none of the friend routes take a body) |

---

## 3. REST routes

### 3.1 `GET /friend-req/friends/status`: my friend list
No error conditions apart from auth.
Returns `{ data: Profile[] }` (accepted friends only, in the caller's language). No friends returns `data: []`.

### 3.2 `GET /friend-req/friend/requests?type=sent|received`: pending requests
| # | Condition | Status | Message |
|---|---|---|---|
| 1 | `type` missing or not exactly `sent` / `received` | 400 | `Invalid request type!` |

- `sent` returns `{ data: [{ id, receiver: Profile, status: 0, createdAt, updatedAt }] }`
- `received` returns `{ data: [{ id, sender: Profile, status: 0, createdAt, updatedAt }] }`
- Only **pending** requests are returned. Requests whose other player is blocked or deleted are left out. No requests returns `data: []`.

### 3.3 `GET /friend-req/friend/remove/:friend_playerId`: unfriend
This is a **GET**, not a DELETE.

| # | Condition | Status | Message |
|---|---|---|---|
| 1 | No user has that `playerId` (the format isn't checked, so `abc` also ends here) | 404 | `Friend do not found!` |
| 2 | There's no friend record between the caller and that player (including when it's the caller's own id) | 404 | `Friend do not found!` |

Success 200 `{ message: i18n:FriendRemovedSuccessfully }`. Then:
- Both players, if online, get `friend:presence:changed { version, online:false, friend:{id:<playerId>}, totalFriends }`.
- The removed player gets `friend:list:update { friendListUpdated: true }`, which means re-fetch the friend list.

> ⚠ It removes a friend record **of any status**, so it also deletes a **pending** request in either direction. See section 7, #3.

### 3.4 `GET /user/search?text=&limit=&page=`: player search
No request-validation errors. Bad values are corrected or ignored:

| Input | Behaviour |
|---|---|
| `text` missing, empty or spaces only | 200 `{ data: [], total: 0, page, limit }` |
| `text` longer than 32 chars | Cut to 32 chars, no error |
| `limit` or `page` missing, `0`, or not a number; or `page < 1` | **Both** reset to `limit=100, page=1` |
| `limit` very large | Allowed, there's no maximum (see section 7) |
| `limit` negative with a valid page | Unhandled, so it can return **500** (see section 7) |

Search rules:
- **`text` is exactly 10 digits**: looks up that `playerId` exactly. Returns 0 or 1 rows.
- **Any other text**: matches against `firstName` only (`lastName` isn't searched), case-insensitive. Rows are sorted exact match first, then starts-with, then contains, then by name A–Z. Regex special characters are escaped.
- **Always left out of results:**
  - the caller
  - players who are already friends
  - players the caller sent a pending request to
  - players who sent the caller a pending request
  - blocked or inactive accounts
  - admins

Returns `{ data: Profile[], total: number, page: number, limit: number }`.

### 3.5 `GET /recent-player/list`
No error conditions apart from auth.
Returns `{ data: Profile[] }`, at most 50, newest first. The list includes links in **both directions** (people you played with, and people who played with you).

When a recent player is added (backend only, the client never calls this):
- It happens after a match is settled, for every other player in that match.
- Not added: yourself, current friends, or a pair that is already linked.
- When two recent players become friends, their recent-player link is deleted.

### 3.6 `GET /recent-player/seed` (dev only)
This is a test helper that adds **every** user to the caller's recent list. **Don't use it in Unity tests against shared servers.** See section 7.

---

## 4. Socket events (namespace `/socket`)

Every event runs these checks first, in this order:

| # | Condition | `message` event | Ack |
|---|---|---|---|
| 1 | Socket has no user | `{status:401, i18n:Unauthorized}` | `{ok:false,status:401}` |
| 2 | Payload fails the DTO | `{status:400, code:"INVALID_SOCKET_PAYLOAD", message:<first error>}` | `{ok:false}` |
| 3 | Rate limit exceeded (per user, per event) | `{status:429, code:"RATE_LIMITED", i18n:RateLimited}` | `{ok:false}` |

Rate limits: `friend:request:send`, `friend:request:accept` and `friend:request:reject` each allow **20 per 60s**. `friend:online:get` allows **30 per 60s**. Payloads that fail validation don't count toward the limit. Extra unknown payload fields are ignored.

### 4.1 `friend:request:send` `{ receiver_id }`
DTO: `receiver_id` is required and must be exactly 10 digits (`receiver_id must be a 10-digit playerId`). It's a **playerId**, not a Mongo id.

| # | Condition | Status | Message key |
|---|---|---|---|
| 1 | No active player has that `playerId` (missing, blocked, inactive or admin) | 400 | `ReceiverNotFound` |
| 2 | Receiver is the caller | 400 | `CannotFriendSelf` |
| 3 | Caller's own account can't be loaded | 400 | `InvalidSenderId` |
| 4 | Already friends | 400 | `AlreadyFriends` |
| 5 | Caller already sent a pending request to them | 400 | `FriendRequestPending` |
| 6 | They already sent the caller a pending request | 400 | `FriendRequestAlreadyReceived` |
| 7 | Caller has 200 friends | 400 | `FriendLimitReached` |
| 8 | Receiver has 200 friends | 400 | `OtherFriendLimitReached` |
| 9 | Two sends at the same moment (the duplicate is blocked) | 400 | `FriendRequestPending` |
| 10 | Any other server error | 500 | `SomethingWentWrong` |

Success:
- The caller gets `message {status:200, i18n:FriendRequestSent}` and the ack `{ok:true,status:200}`.
- The receiver gets `friend:request:received`:
  ```json
  { "request": { "id": "string", "sender": { "id": "string", "first_name": "string|null", "last_name": "string|null", "equipped_avatarFrame": "number", "equipped_nameFrame": "number", "rank_text": "string|null", "rank_id": "number|null", "level": "number|null", "avatar_id": "number", "picture": "string|null" } }, "message": "string" }
  ```
- If the receiver is offline, nothing is lost. On their next connect the server **replays** `friend:request:received` once for every pending request they've received.

### 4.2 `friend:request:accept` `{ requestId }`
DTO: `requestId` is required and must be a Mongo id. It's the request `id`, not a playerId.

| # | Condition | Status | Message key / code |
|---|---|---|---|
| 1 | No request has that id | **500** | `SomethingWentWrong` (see section 7, #1) |
| 2 | Request is no longer pending | 400 | `FriendRequestNotFound` |
| 3 | Caller isn't the receiver (e.g. the sender tries to accept their own request) | **403** | `CannotRespondFriendRequest`, `code:"FRIEND_REQUEST_FORBIDDEN"` |
| 4 | Sender account no longer exists | 400 | `InvalidSenderId` |
| 5 | Caller (receiver) has 200 friends | 400 | `FriendLimitReached` |
| 6 | Sender has 200 friends | 400 | `OtherFriendLimitReached` |
| 7 | Request was answered by another call at the same moment | 400 | `FriendRequestNotFound` |
| 8 | Any other server error | 500 | `SomethingWentWrong` |

The ack is always `{ ok: true }` (see 2. Socket).

Success:
- The caller gets **no** success `message`. Treat no error `message` as success, or watch for `friend:presence:changed`.
- The sender gets `message {status:200, "<i18n:YourFriendReqAccepted> <receiver name>"}`.
- Both players, if online, get `friend:presence:changed`:
  - `{ version, totalFriends, online:true, friend:Profile }` if the new friend is online
  - `{ version, totalFriends }` (count only) if the new friend is offline
- If the two were recent players, that link is removed.

### 4.3 `friend:request:reject` `{ requestId }`
DTO: same as accept.

| # | Condition | Status | Message key / code |
|---|---|---|---|
| 1 | No request has that id | **500** | `SomethingWentWrong` (see section 7, #1) |
| 2 | Request is no longer pending | 400 | `FriendRequestNotFound` |
| 3 | Caller isn't the receiver | **403** | `CannotRespondFriendRequest`, `code:"FRIEND_REQUEST_FORBIDDEN"` |
| 4 | Sender account no longer exists | 400 | `InvalidSenderId` |
| 5 | Any other server error | 500 | `SomethingWentWrong` |

The ack is always `{ ok: true }`.

Success:
- The request is **deleted**, so the sender can send a new one straight away. There's no cooldown.
- The caller gets no success `message`.
- The sender gets `message {status:201, "<i18n:YourFriendReqRejected> <receiver name>"}`. Note the status is **201**, not 200.

### 4.4 `friend:online:get` (no payload)
No errors apart from the shared checks. Emits `friend:online:snapshot`.

### 4.5 Server-pushed friend events
| Event | When | Payload |
|---|---|---|
| `message {status:202}` | Right after a successful socket connect | `{ status: 202 }` |
| `friend:online:snapshot` | On connect and after `friend:online:get` | `{ version, onlineCount, totalFriends, friends: Profile[] }` (online friends only) |
| `friend:request:received` | When a request is sent, and replayed on connect | See 4.1 |
| `friend:presence:changed` | A friend comes online or goes offline, or a friend is added or removed | `{ version, online?, friend?, totalFriends? }`. `online:false` + `friend:{id}` means remove them from the online list. A "friend is online" toast `message` also comes when a friend comes online. |
| `friend:list:update` | You were unfriended | `{ friendListUpdated: true }` means re-fetch `GET /friend-req/friends/status` |

`version` increases for each recipient. Drop any presence event whose version is older than the last one you applied.

---

## 5. State rules (what each player sees in each situation)

| Situation between A and B | A searches B | A sends to B | B sends to A | A unfriends B (GET remove) |
|---|---|---|---|---|
| No relation | Shown | OK | OK | 404 |
| A → B pending | Hidden | `FriendRequestPending` | `FriendRequestAlreadyReceived` | **Deletes the pending request** |
| Friends | Hidden | `AlreadyFriends` | `AlreadyFriends` | OK |
| After a reject | Shown | OK | OK | 404 |
| After an unfriend | Shown | OK | OK | 404 |

## 6. Behaviour Unity should not test as "errors"
These return 200:
- Search with empty text.
- Search with no results.
- An empty friend list, request list or recent-player list.
- A search for your own playerId returns `data: []`, not an error.

## 7. Known issues in the backend (flagged, not changed)
1. **Accept or reject with a well-formed but unknown `requestId` returns 500** `SomethingWentWrong` instead of 400 `FriendRequestNotFound`.
2. **Accept and reject always ack `{ok:true}`**, even when they failed. `friend:request:send` gives a correct ack.
3. **Unfriend (`GET /friend-req/friend/remove/:playerId`) also deletes pending requests** in either direction, and it's a GET that changes data.
4. Unfriend doesn't check the `playerId` format, and it finds blocked or deleted users by playerId, where friend requests only find active ones.
5. Search has **no maximum `limit`**, and a negative `limit` isn't handled (it can return 500).
6. Search matches `firstName` only, not `lastName`.
7. `GET /recent-player/seed` is a dev helper that's still exposed (the code says "remove on production").
8. Reject notifies the sender with `status:201` while accept uses `200`. The receiver gets no success `message` for either.
9. All HTTP error messages for friends are English only (`Friend do not found!`, `Invalid request type!`).

---

## Unity checklist
- [ ] `friend:request:send` takes a **10-digit playerId**. Accept and reject take the **request `id`** (Mongo id) from `friend:request:received` or the pending list.
- [ ] Don't rely on the accept/reject ack. Use the `message` event status (400/403/500) to detect failure.
- [ ] Handle `code:"FRIEND_REQUEST_FORBIDDEN"` (403) and `code:"INVALID_SOCKET_PAYLOAD"` (400).
- [ ] Expect `friend:request:received` replays on every reconnect, and de-duplicate them by `request.id`.
- [ ] On `friend:list:update`, re-fetch the friend list.
- [ ] Drop `friend:presence:changed` / `friend:online:snapshot` events with an older `version`.
- [ ] Friend cap is 200, checked for both players on send and on accept.
- [ ] Search hides friends and pending players, so to show "Requested" or "Friend" states you need the request and friend lists.
- [ ] Search text over 32 chars is cut silently. Validate the length on the client if the UI needs it.
