# Unity Team — Final API & Socket Change Guide

**Compare:** Production (`main` @ `http://64.227.171.181:5000`) vs `feature/otherUserProfile`  
**Generated:** 2026-08-14  

**Separate full reports:**
- Production/main (live test): `PRODUCTION-MAIN-API-SOCKET-CONTRACT-REPORT.md`
- Main code inventory (91 routes): `MAIN-BRANCH-FULL-API-SOCKET-CONTRACT-REPORT.md`
- Feature branch: `FEATURE-BRANCH-API-SOCKET-CONTRACT-REPORT.md`

**Test rerun summary:**

| Environment | Live suite | Result |
|-------------|------------|--------|
| Production (main) | `production-main-test-rerun.txt` | 37/39 pass |
| Local (feature) | `feature-local-live-test-rerun.txt` | 29/39 pass* |

\*Feature failures are mostly old test URLs; real contract changes are listed below.

---

## Quick rule for Unity

After deploy, treat **`data.id` from login as `playerId` (10-digit string)** everywhere in UI, friends, leaderboard, and socket — **not** as Mongo ObjectId.  
Keep using **Bearer JWT** exactly as today. Do **not** put mongo id in URL paths for own-profile/settings anymore.

---

## 1. Auth / login

### `POST /auth/login/guest` (also google/facebook/apple responses)

| | Production (main) | Feature branch |
|--|-------------------|----------------|
| Response `data.id` | `"6a7ed45e0518fda152a2fb8b"` (24-char mongo) | `"6083826634"` (10-digit playerId) |
| JWT | mongo `user_id` | mongo `user_id` (unchanged) |
| Other profile fields | same shape | same shape |

**Unity change:**  
- Replace all uses of login `data.id` as mongo id → store as **`playerId` string**.  
- Do not use login `data.id` in ObjectId validation or mongo-only APIs unless backend explicitly requires mongo (rare; mostly internal).

---

## 2. User profile HTTP

### `GET` own profile

| Production | Feature |
|------------|---------|
| `GET /user/find/{mongoUserId}` | `GET /user/find` |
| Path param required | **No path param** — auth token identifies user |

**Response change:** `data.id` = playerId (was mongo).

**Unity change:**
```csharp
// BEFORE
GET /user/find/{storedMongoId}

// AFTER
GET /user/find
Authorization: Bearer {token}
```

---

### `PATCH` update profile

| Production | Feature |
|------------|---------|
| `PATCH /user/update/{mongoUserId}` | `PATCH /user/update` |

Body unchanged: `{ firstName?, lastName?, picture?, avatarId?, liveStatus?, tutorialProgress?, fcmToken? }`

**Unity change:** remove user id from URL; keep token auth only.

---

### `GET /user/search`

| Field | Production | Feature |
|-------|------------|---------|
| Each result `id` | mongo ObjectId | **playerId** |

**Unity change:** display/search/friend-target ids from search results are now playerId strings.

---

## 3. Game settings HTTP

### Get settings

| Production | Feature |
|------------|---------|
| `GET /game-setting/user/{mongoUserId}` | `GET /game-setting/user` |

**Response change:**

| Field | Production | Feature |
|-------|------------|---------|
| `data.user_id` | present (mongo) | **removed** |
| `data.id` | setting doc mongo id | setting doc mongo id (unchanged) |

**Unity change:**
```csharp
// BEFORE
GET /game-setting/user/{mongoUserId}

// AFTER
GET /game-setting/user
```

Update still uses setting document id: `PATCH /game-setting/update/{settingMongoId}` (unchanged).

---

## 4. Friends HTTP

### Friend list

**`GET /friend-req/friends/status`** — URL unchanged.

| Field | Production | Feature |
|-------|------------|---------|
| Each friend `id` | mongo | **playerId** |

---

### Unfriend

| Production | Feature |
|------------|---------|
| `GET /friend-req/friend/remove/{mongoFriendId}` | `GET /friend-req/friend/remove/{friend_playerId}` |

**Unity change:**
```csharp
// BEFORE
GET /friend-req/friend/remove/{friendMongoId}

// AFTER
GET /friend-req/friend/remove/{friendPlayerId}   // exactly 10 digits
```

---

### Friend request HTTP CRUD — REMOVED on feature

These work on production today but return **404** on feature:

| Method | URL |
|--------|-----|
| POST | `/friend-req/create` |
| PATCH | `/friend-req/update/{requestId}` |
| GET | `/friend-req/find/{requestId}` |
| DELETE | `/friend-req/delete/{requestId}` |

**Unity change:** use **socket only** for send/accept/reject (see section 5). Remove any fallback HTTP friend-create if present.

---

## 5. Friends Socket.IO

Namespace: `/socket` (unchanged)  
Auth: `auth.token = access_token` (unchanged)

### `friend:request:send`

| | Production | Feature |
|--|------------|---------|
| Payload | `{ sender_id: mongoId, receiver_id: mongoId }` | `{ receiver_id: "1234567890" }` |
| sender | client sends mongo id | **server uses connected user** — omit sender |
| receiver | mongo id | **10-digit playerId** |

**Unity change:**
```json
// BEFORE
{ "sender_id": "6a7ed45e0518fda152a2fb8b", "receiver_id": "6a7ed3c30518fda152a2f6bd" }

// AFTER
{ "receiver_id": "5523174089" }
```

---

### `friend:request:accept` / `friend:request:reject`

**No change:**
```json
{ "requestId": "<24-char mongo request id>" }
```

---

### `friend:request:received` (server → client)

| Field | Production | Feature |
|-------|------------|---------|
| `request.sender.id` | mongo | **playerId** |

---

### `friend:online:snapshot` (server → client)

| Field | Production | Feature |
|-------|------------|---------|
| `friends[].id` | mongo | **playerId** |

---

### `friend:presence:changed` (server → client)

| Field | Production | Feature |
|-------|------------|---------|
| `friend.id` | mongo | **playerId** |

**Unity change:** update friend row keys/cache to string playerId, not ObjectId parser.

---

## 6. Leaderboard HTTP

**`GET /leaderboard/table`** — URL/query unchanged.

| Field | Production | Feature |
|-------|------------|---------|
| Row `user_id` | mongo ObjectId | **playerId** |

**Unity change:** when opening another player's profile from leaderboard, use playerId with new profile/search APIs — not mongo id.

---

## 7. Recent players HTTP

**`GET /recent-player/list`** — URL unchanged.

| Field | Production | Feature |
|-------|------------|---------|
| Each entry `id` | mongo | **playerId** |

---

## 8. Routes removed on feature — update or remove Unity calls

| URL | Production status | Feature status | Unity action |
|-----|-------------------|----------------|--------------|
| `PATCH /car-config/update/car/{carAssetId}` | 200 | **404** | **Confirm with backend** — garage loadout API removed; may need restore or alternate flow |
| `POST /rank-progress/create` | 201 | **404** | Remove call or confirm replacement |
| `GET /rank-progress/user/{id}` | 200 | **404** | Remove call or confirm replacement |
| `GET /user-auth-provider/userAll/{id}` | 200 | **404** | Remove if used |
| `GET /user-auth-provider/lookup` | 200 | **404** | Remove if used |
| `POST /match-player-data/create` | 404 | 404 | Already unused on prod |

---

## 9. Body fields that still expect mongo id (pitfall)

These DTOs still validate mongo ObjectId in body even though server overwrites from token:

| URL | Field | Unity fix |
|-----|-------|-----------|
| `POST /game-open/create` | `user_id` | **Omit** `user_id` from body OR send valid mongo id from JWT decode — do **not** send playerId here |
| `POST /game-data-trxn/create` | `userId` | Same — omit or use mongo from JWT, not playerId |

On feature, sending login `data.id` (now playerId) in these bodies causes **400**.

---

## 10. Unchanged (no Unity change expected)

| Item | Notes |
|------|-------|
| Socket namespace `/socket` | same |
| JWT auth header | same |
| `friend:request:accept/reject` payload | `requestId` still mongo |
| Match history routes | same |
| `PATCH /match-player-data/update` | same |
| Store, inventory, rewards, gamemode, cars | same URLs |
| Achievement progress `GET /achievement-progress/user` | same URL |
| `GET /achievement` | 404 on both prod and feature |

---

## 11. Side-by-side URL map (most important)

| Feature | Production URL | Feature URL |
|---------|----------------|---------------|
| Own profile | `GET /user/find/{mongoId}` | `GET /user/find` |
| Update profile | `PATCH /user/update/{mongoId}` | `PATCH /user/update` |
| Game settings | `GET /game-setting/user/{mongoId}` | `GET /game-setting/user` |
| Unfriend | `GET /friend-req/friend/remove/{mongoId}` | `GET /friend-req/friend/remove/{playerId}` |
| Friend send (socket) | `friend:request:send` + mongo ids | `friend:request:send` + `{ receiver_id: playerId }` |

---

## 12. Backend deploy checklist (inform QA)

1. Merge `feature/otherUserProfile` → `main`
2. Run migration `20260814070000-backfillUniquePlayerIds.js` on production DB
3. Deploy backend; Redis user cache flush happens in migration
4. Unity build with changes above must go out **with or before** backend deploy to avoid id/route mismatches

---

## 13. Reference files

| File | Purpose |
|------|---------|
| `PRODUCTION-MAIN-API-SOCKET-CONTRACT-REPORT.md` | Full main/prod contract + test results |
| `FEATURE-BRANCH-API-SOCKET-CONTRACT-REPORT.md` | Full feature contract + test results |
| `route-diff-main-to-feature.txt` | All removed/added HTTP routes |
| `api-contract-compare.json` | Live request/response samples prod vs local |
| `production-main-test-rerun.txt` | Prod test log |
| `feature-local-live-test-rerun.txt` | Feature test log |

---

## 14. Minimum Unity checklist (copy to ticket)

- [ ] Store login `data.id` as **playerId** (10 chars), not mongo
- [ ] Change `GET /user/find` — remove path id
- [ ] Change `PATCH /user/update` — remove path id
- [ ] Change `GET /game-setting/user` — remove path id; stop reading `user_id` in response
- [ ] Change unfriend URL to `/friend-req/friend/remove/{playerId}`
- [ ] Socket send: only `{ receiver_id: playerId }`
- [ ] Parse all friend/leaderboard/search `id` / `user_id` as playerId
- [ ] Remove HTTP friend create/update if used
- [ ] Fix `POST /game-open/create` body — do not send playerId as `user_id`
- [ ] Verify garage flow — `PATCH /car-config/update/car/{id}` removed on feature
