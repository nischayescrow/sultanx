# Crew: backend validation and error rules (for Unity unit tests)

Covers every crew condition the backend checks: the REST routes under `/crew` and the crew socket events.
Backend modules involved: `crew`, `crew-member`, `crew-join-request`, `crew-config`, `crew-season-score`, and the crew handlers in `socket`.

Checks are listed **in the order the server runs them**. The first one that fails is the error you get.

---

## 1. Enums the client sends or receives

| Name | Values |
|---|---|
| `CrewRole` | `0` Leader · `1` Officer · `2` Member |
| `CrewVisibility` | `0` Public · `1` Private |
| `memberAction` (PATCH) | `0` Promote to officer · `1` Make leader · `2` Remove from crew · `3` Demote officer to member |
| `joinState` (search rows) | `0` Request · `1` Requested · `2` Full |
| `inviteState` (invite targets) | `0` Invite · `1` Invited · `2` In this crew |
| `CrewJoinStatus` (socket `status`) | `0` Pending · `1` Accepted · `2` Rejected · `3` Cancelled |

## 2. Live limits (crew config)

The admin panel can change these. Defaults:

| Rule | Default |
|---|---|
| `maxMembers` | 30 |
| `maxOfficers` | 3 |
| Name length (after trimming and collapsing spaces) | 1–20 |
| Tag length | 3–4 |
| `emblemIds` | `[1..8]` (get the live list from `GET /crew/emblems`) |

If no crew config is active, create and update return **400** `Crew config is not available`, `GET /crew/emblems` returns `[]`, and `maxMembers` reads as `0` (no size limit).

---

## 3. Error formats

### HTTP
```json
{ "statusCode": "number", "message": "string | string[]", "error": "string" }
```
```json
{ "statusCode": 400, "message": "Crew not found", "error": "Bad Request" }
```
- **DTO validation errors** (marked `DTO` below) return `message` as an **array** with one entry per failing field. The text is class-validator's default English. Assert the status, not the text.
- Any request field that isn't documented returns **400** `property X should not exist`.
- **Localized** errors (`i18n:Key` below) come back in the user's language (en/ar). Every other error is English only.

### Socket
Every crew socket error is sent to the acting client as a `message` event, and the ack also carries the result.
```json
// "message" event
{ "status": "number", "message": "string", "code": "string (only on 400 payload errors and 429)" }
// ack
{ "ok": "boolean", "status": "number (missing on payload-validation and rate-limit failures)" }
```
Success sends a `message` toast with `status: 200` only for `crew:join:request` and `crew:invite:send`. The ack is always `{ "ok": true, "status": 200 }`.

### Applies to every route and event
| Condition | Result |
|---|---|
| No `Authorization: Bearer <token>`, or the token is invalid or expired | HTTP **401** `Unauthorized` |
| Token is valid but the Redis session is gone (logged in elsewhere or logged out) | HTTP **401** `No active session, please login again!` |
| Socket handshake has no or a bad token | `message {status:401}`, then the connection is refused (`Unauthorized`) |
| Socket handshake session is gone | `message {status:401, i18n:NoActiveSession}`, then the connection is refused |
| HTTP rate limit (two global buckets, the "short" one and the "default" one; the backend sets both values in env) | HTTP **429** |
| Unexpected server failure (DB or Redis down) | HTTP **500** `Internal server error` / socket: no ack |

---

## 4. REST routes

### 4.1 `POST /crew`: create a crew
Body: `name` string, `tag` string, `emblemId` int, `visibility` 0|1

| # | Condition | Status | Message |
|---|---|---|---|
| 1 | `name` missing, not a string, empty, or > 64 chars | 400 | DTO |
| 2 | `tag` missing or not matching `^[A-Za-z0-9]{2,4}$` | 400 | DTO `Crew tag must be letters or numbers` |
| 3 | `emblemId` missing, not an int, or < 1 | 400 | DTO |
| 4 | `visibility` not 0 or 1 | 400 | DTO |
| 5 | Caller is already in a crew | **409** | `You are already in a crew` |
| 6 | No active crew config | 400 | `Crew config is not available` |
| 7 | Trimmed name length is outside config min–max (e.g. `"   "` or 21+ chars) | 400 | `Crew name must be 1-20 characters` |
| 8 | Tag length is outside config min–max (e.g. `"AB"`) | 400 | `Crew tag must be 3-4 letters or numbers` |
| 9 | `emblemId` isn't in the config's `emblemIds` | 400 | `Emblem is not available` |
| 10 | Name is already used (case-insensitive, spaces collapsed) | 400 | `i18n:CrewNameTaken` |
| 11 | Tag is already used (the tag is uppercased first) | **409** | `Crew tag is already taken` |
| 12 | Couldn't generate a unique crew code after 8 tries (very unlikely) | 409 | `Could not assign a crew code` |

Success **201**: `{ message: i18n:CrewCreatedSuccessfully, data: <crew detail> }`. The caller becomes the Leader. Name is saved trimmed, tag uppercased, and `crewCode` is `CR-#####`.

### 4.2 `GET /crew/emblems`
No error conditions apart from auth. Returns `{ data: { emblemIds: number[] } }`, or `[]` if no config is active.

### 4.3 `GET /crew/search?q=`
| # | Condition | Status | Message |
|---|---|---|---|
| 1 | `q` > 32 chars | 400 | DTO |

Behaviour to test:
- If `q` is exactly `CR-` + 5 digits (case-insensitive), the search looks up that crew code and **can return a Private crew**. Any other `q` searches Public crews by name or tag, returning at most 100 rows.
- No match returns 200 with `rows: []`, not 404.
- `joinState` for each row is `2` Full if `memberCount >= maxMembers`, else `1` if the caller has a pending join request to that crew, else `0`. Full is checked first.
- `seasonRank` is `null` when there's no active season or the crew has no score yet.

### 4.4 `GET /crew/leaderboard?limit=&page=`
| # | Condition | Status | Message |
|---|---|---|---|
| 1 | `limit` not an int, or outside 1–100 (default 50) | 400 | DTO |
| 2 | `page` not an int, or < 0 (default 0) | 400 | DTO |
| 3 | No active season | **500** | `no active season found!!` |
| 4 | Active season has no valid `endDate` | 404 | `No active season found` |

A page past the end returns 200 with `rows: []`. `isMine` is true on the caller's own crew row.

### 4.5 `GET /crew/join-requests`: pending requests to the caller's crew
| # | Condition | Status | Message |
|---|---|---|---|
| 1 | Caller isn't in a crew, or is only a Member | **403** | `i18n:OnlyCrewStaff` |

Returns `memberCount`, `maxMembers`, `spotsLeft` (never below 0) and `requests[]`.

### 4.6 `GET /crew/invite-targets?tab=friends|recent`
| # | Condition | Status | Message |
|---|---|---|---|
| 1 | `tab` missing or not `friends` / `recent` | 400 | DTO |

- If the caller isn't in a crew or is only a Member, the response is **200 with `data: []`**, not 403.
- `inviteState` is `2` if the player is already in this crew, else `1` if a pending invite exists, else `0`. Players in a different crew still show `0` with their `crewTag` filled in.

### 4.7 `GET /crew/invites/received`
No error conditions apart from auth. Returns pending invites for the caller, or `[]`. Invites to crews that have since been deleted are left out.

### 4.8 `GET /crew/:id?fields=`
| # | Condition | Status | Message |
|---|---|---|---|
| 1 | `:id` isn't a valid Mongo id | 400 | `Invalid mongo id` |
| 2 | `fields` has a key not in the list below | 400 | `Unknown crew fields: <keys>` |
| 3 | Crew doesn't exist | 404 | `Crew not found` |

Allowed `fields`: `id,name,tag,emblemId,visibility,crewCode,memberCount,maxMembers,officerCount,maxOfficers,seasonRank,score,gapToAbove,above,contributors,myRole,members`. Leaving `fields` out or blank returns everything.
- **Anyone can view any crew, including Private ones.** `myRole` is `null` when the caller isn't a member.

### 4.9 `PATCH /crew/:id`: edit the crew card **or** run one member action
Body, either the card fields (`name`, `tag`, `emblemId`, `visibility`, all optional) **or** `playerId` (10 digits) + `memberAction` (0–3).

DTO checks (400): `name` 1–64 chars · `tag` `^[A-Za-z0-9]{1,8}$` · `emblemId` int ≥ 1 · `visibility` 0|1 · `playerId` `^\d{10}$` (`playerId must be a 10-digit playerId`) · `memberAction` one of 0,1,2,3.

Shared checks, run first:

| # | Condition | Status | Message |
|---|---|---|---|
| 1 | Invalid `:id` | 400 | `Invalid mongo id` |
| 2 | Crew doesn't exist | 404 | `Crew not found` |
| 3 | Caller isn't a member of **this** crew | 400 | `i18n:NotInCrew` |

**A. Card edit** (no `playerId` and no `memberAction` sent)

| # | Condition | Status | Message |
|---|---|---|---|
| 4 | Caller isn't the Leader | 400 | `i18n:CrewLeaderOnly` |
| 5 | Body is empty | 400 | `No crew fields to update` |
| 6 | No active config | 400 | `Crew config is not available` |
| 7 | Name length outside config | 400 | `Crew name must be 1-20 characters` |
| 8 | Name taken by **another** crew | **409** | `Crew name is already taken` |
| 9 | Tag length outside config | 400 | `Crew tag must be 3-4 letters or numbers` |
| 10 | Tag taken by another crew | 409 | `Crew tag is already taken` |
| 11 | Emblem not in config | 400 | `Emblem is not available` |
| 12 | Crew deleted while the request was running | 404 | `Crew not found` |

Keeping the crew's own current name or tag is allowed.

**B. Member action** (`playerId` or `memberAction` sent)

| # | Condition | Status | Message |
|---|---|---|---|
| 4 | A card field was also sent | 400 | `i18n:CrewUpdateOneChange` |
| 5 | Only one of `playerId` / `memberAction` was sent | 400 | `i18n:CrewMemberActionRequired` |
| 6 | No player has that `playerId` | 400 | `i18n:CrewPlayerNotFound` |
| 7 | Target isn't in this crew | 400 | `i18n:CrewMemberNotInCrew` |

Then, per action:

| Action | Condition | Status | Message |
|---|---|---|---|
| `0` Promote | Caller isn't the Leader | 400 | `i18n:CrewLeaderOnly` |
| | Target is the Leader (including the caller themself) | 400 | `i18n:CrewCannotChangeLeader` |
| | Target is already an Officer | 400 | `i18n:CrewAlreadyOfficer` |
| | Officer count ≥ `maxOfficers` | 400 | `i18n:CrewOfficerLimitReached` |
| `1` Make leader | Caller isn't the Leader | 400 | `i18n:CrewLeaderOnly` |
| | Target is the Leader or the caller | 400 | `i18n:CrewCannotChangeLeader` |
| | *Success:* target becomes Leader and the old leader becomes **Member** (not Officer) | | |
| `3` Demote | Caller isn't the Leader | 400 | `i18n:CrewLeaderOnly` |
| | Target is the Leader | 400 | `i18n:CrewCannotChangeLeader` |
| | Target isn't an Officer | 400 | `i18n:CrewDemoteOfficerOnly` |
| `2` Remove (self, i.e. **leave crew**) | Caller is the Leader | 400 | `i18n:CrewLeaderMustTransferBeforeLeave` |
| | *Officers and Members can always leave* | | |
| `2` Remove (another player) | Caller is a Member | 400 | `i18n:OnlyCrewStaff` |
| | Caller is an Officer and the target isn't a Member | 400 | `i18n:CrewOfficerRemovesMembersOnly` |
| | *The Leader can remove Officers and Members* | | |

Success **200**: `{ message: i18n:CrewUpdatedSuccessfully }` (no `data`). Call `GET /crew/:id` again to refresh.

### 4.10 `DELETE /crew/:id`
| # | Condition | Status | Message |
|---|---|---|---|
| 1 | Invalid `:id` | 400 | `Invalid mongo id` |
| 2 | Crew doesn't exist | 404 | `Crew not found` |
| 3 | Caller isn't this crew's Leader | **403** | `Only the crew leader can do this` |

Success 200 `{ message: i18n:CrewDeletedSuccessfully }`. This deletes all members, pending requests and invites, and season scores. Deleting is the only way a Leader who is the last member can leave.

---

## 5. Socket events (namespace `/socket`)

Every event runs these checks first, in this order:

| # | Condition | `message` event | Ack |
|---|---|---|---|
| 1 | Socket has no user | `{status:401, i18n:Unauthorized}` | `{ok:false,status:401}` |
| 2 | Payload fails the DTO | `{status:400, code:"INVALID_SOCKET_PAYLOAD", message:<first error>}` | `{ok:false}` |
| 3 | Rate limit exceeded (per user, per event) | `{status:429, code:"RATE_LIMITED", i18n:RateLimited}` | `{ok:false}` |

Rate limits: `crew:members:get` allows 30 per 60s. `crew:join:request`, `crew:join:respond`, `crew:invite:send` and `crew:invite:respond` each allow 20 per 60s. Payloads that fail validation don't count toward the limit. Extra unknown fields in a socket payload are ignored, not rejected.

### 5.1 `crew:members:get` (no payload)
| Condition | Status | Message |
|---|---|---|
| Caller isn't in a crew | 404 | `i18n:NotInCrew` |

Success: emits `crew:members:snapshot` `{version, crewId, onlineCount, memberCount, members[]}` (online members only) and joins the room `crew:{crewId}`.

### 5.2 `crew:join:request` `{ crewId }`
DTO: `crewId` is a required Mongo id.

| # | Condition | Status | Message |
|---|---|---|---|
| 1 | Caller is already in a crew | 400 | `i18n:AlreadyInCrew` |
| 2 | Crew doesn't exist | 404 | `i18n:CrewNotFound` |
| 3 | Crew is full | 400 | `i18n:CrewIsFull` |
| 4 | Caller already has a pending request to this crew | 400 | `i18n:CrewJoinAlreadyRequested` |

Success: toast `{status:200, i18n:CrewJoinRequestSent}`. Every **online** Leader and Officer gets `crew:join:requested` plus a `message` toast. Private crews accept requests too; visibility isn't checked.

### 5.3 `crew:join:respond` `{ requestId, accept }` (Leader or Officer)
DTO: `requestId` Mongo id, `accept` boolean.

| # | Condition | Status | Message |
|---|---|---|---|
| 1 | Request doesn't exist, isn't pending, or is an invite | 404 | `i18n:CrewJoinRequestNotFound` |
| 2 | Caller isn't a Leader or Officer of **that** crew | 403 | `i18n:OnlyCrewStaff` |
| *accept=false* | Always succeeds. The requester gets `crew:join:resolved {status:2}`. Other online staff get `crew:join:removed`. | | |
| 3 | accept=true and the crew is full (the request **stays pending**) | 400 | `i18n:CrewIsFull` |
| 4 | accept=true and the requester has joined another crew meanwhile (request is set to Cancelled), **or the crew was deleted** | 400 | `i18n:PlayerAlreadyInCrew` |

Accept success: the requester gets `crew:join:resolved {status:1}`, and **all of their other pending requests and invites are cancelled**. Each affected crew's staff gets `crew:join:removed`, and each inviter gets `crew:invite:resolved {status:3}`. Online crew members get `crew:member:presence`, and the new member gets `crew:members:snapshot`.

### 5.4 `crew:invite:send` `{ playerId }` (Leader or Officer)
DTO: `playerId` 10 digits.

| # | Condition | Status | Message |
|---|---|---|---|
| 1 | Caller isn't in a crew, or is only a Member | 403 | `i18n:OnlyCrewStaff` |
| 2 | No player has that `playerId` | 404 | `i18n:ReceiverNotFound` |
| 3 | Target is the caller | 400 | `i18n:CannotInviteSelf` |
| 4 | Target is neither a friend nor a recent player of the caller | 400 | `i18n:CrewInviteNotAllowed` |
| 5 | Target is already in **this** crew | 400 | `i18n:PlayerAlreadyInCrew` |
| 6 | Caller's crew no longer exists | 404 | `i18n:CrewNotFound` |
| 7 | Crew is full | 400 | `i18n:CrewIsFull` |
| 8 | This crew already has a pending invite to the target | 400 | `i18n:CrewInviteAlreadySent` |

Success: toast `{status:200, i18n:CrewInviteSent}`. If the target is online, they get `crew:invite:received` plus a toast. A target who is **in a different crew can still be invited**; that only fails when they try to accept (see 5.5 #3).

### 5.5 `crew:invite:respond` `{ requestId, accept }` (invited player)
DTO: `requestId` Mongo id, `accept` boolean.

| # | Condition | Status | Message |
|---|---|---|---|
| 1 | Invite doesn't exist, isn't pending, isn't an invite, or wasn't sent to the caller | 404 | `i18n:CrewInviteNotFound` |
| *accept=false* | Always succeeds. The inviter gets `crew:invite:resolved {status:2}`. | | |
| 2 | accept=true and the crew is full (the invite stays pending) | 400 | `i18n:CrewIsFull` |
| 3 | accept=true and the caller is already in a crew, **or the crew was deleted** (the invite stays pending) | 400 | `i18n:LeaveCrewBeforeAcceptingInvite` |

Accept success: the inviter gets `crew:invite:resolved {status:1}`. All other pending requests and invites are cancelled, the same as in 5.3.

### 5.6 Server-pushed crew events (no client errors)
| Event | When |
|---|---|
| `crew:members:snapshot` | After `crew:members:get`, on connect, or when the caller joins a crew |
| `crew:member:presence` `{version, crewId, onlineCount, memberCount, online?, member}` | A crewmate comes online or goes offline, changes status, joins, is removed or leaves, or has a role change. `online:false` means remove them from the board. `version` increases for each recipient, so drop any event whose version is older than the last one you applied. |
| `crew:join:requested` / `crew:join:removed` | To online staff |
| `crew:join:resolved` | To the requester |
| `crew:invite:received` | To the invited player |
| `crew:invite:resolved` | To the inviter |

---

## 6. Behaviour Unity should not test as "errors"

These look like errors but return 200:
- Search with no match returns `rows: []`.
- A Member calling `invite-targets` gets `[]` back.
- A leaderboard page past the end returns `rows: []`.
- Crew score doesn't change when a player joins or leaves. Only match RankXP after joining counts, and the score never goes below 0.

## 7. Known inconsistencies in the backend (flagged, not changed)

1. A duplicate **name on create** returns `400` localized, but a duplicate name **on update** returns `409` English.
2. The tag DTO allows 2–4 characters on create and 1–8 on update. The config (3–4) is the real limit, so tags outside it get the config's message.
3. `GET /crew/leaderboard` with no active season returns **500** instead of a 4xx or empty list.
4. Accepting a request or invite for a **deleted** crew returns `PlayerAlreadyInCrew` / `LeaveCrewBeforeAcceptingInvite` instead of `CrewNotFound`.
5. `DELETE /crew/:id` sends no socket event, so other members' boards and pending invitees aren't told the crew is gone.
6. `join-requests` returns 403 for Members, but `invite-targets` returns 200 `[]` for them.
7. `i18n:CrewIsPrivate`, `CrewCannotRemoveLeader`, `CrewCannotRemoveSelf` and `CrewPromoteMemberOnly` exist but are never returned.

---

## Unity checklist
- [ ] Assert on the **status code** (and the socket `code` where present), not on the message text. Messages may be en or ar.
- [ ] Handle HTTP DTO errors where `message` is an **array**.
- [ ] Never send extra fields on HTTP requests (that returns 400). Extra fields on socket payloads are ignored.
- [ ] Read limits (`maxMembers`, `maxOfficers`, `emblemIds`) from the API, not hard-coded values.
- [ ] Send PATCH as either a card edit or one member action, never both.
- [ ] A Leader can't leave until they make someone else leader, or delete the crew.
- [ ] Drop `crew:member:presence` / `crew:members:snapshot` events whose `version` is older than the last one applied.
- [ ] After accepting a request or invite, expect all other pending requests and invites for that player to be cancelled.
