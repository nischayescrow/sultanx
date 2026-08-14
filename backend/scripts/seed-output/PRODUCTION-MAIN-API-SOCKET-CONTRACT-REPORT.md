# Production / Main Branch — API & Socket Contract Report

**Baseline code:** `main` @ `c799089`  
**Live server tested:** `http://64.227.171.181:5000`  
**Generated:** 2026-08-14  
**Test log:** `production-main-test-rerun.txt`  
**Full code inventory:** `MAIN-BRANCH-FULL-API-SOCKET-CONTRACT-REPORT.md` (**91 mounted routes**)  
**Route extract:** `main-branch-active-routes.txt` (regex extract; may include disabled-module decorators)

---

## 1. Test summary (production live)

| Suite | Result |
|-------|--------|
| Live E2E + socket (`test:e2e:live`) | **37 pass / 2 fail / 39 total** |
| DTO unit tests (local main codebase N/A — run on feature) | not re-run on prod |

### Failures on production (both are known/expected)

| Endpoint / event | Status | Notes |
|------------------|--------|-------|
| `GET /achievement` | 404 | Route commented out in code on main too |
| `POST /match-player-data/create` | 404 | Route not active on main or prod |

### Socket smoke on production — ALL PASS

- Unauthorized connect → 401 `message`
- `undermaintainance:get-status`
- `friend:online:get`
- `friend:request:send`
- `friend:request:accept`
- `friend:request:reject`
- HTTP unfriend after accept

---

## 2. Global rules (main / production)

| Item | Value |
|------|-------|
| Base URL | `http://64.227.171.181:5000` |
| Socket namespace | `/socket` |
| Auth header (HTTP) | `Authorization: Bearer <access_token>` |
| Auth (socket) | `handshake.auth.token = <access_token>` (raw token, no `Bearer`) |
| Internal user key | JWT claim `user_id` = **Mongo ObjectId** (24 hex chars) |
| Public user id in responses | **`data.id` = Mongo ObjectId** |

---

## 3. Auth — login response (production sample)

**`POST /auth/login/guest`**

Request:
```json
{ "auth_id": "<unique string>" }
```

Response (observed on prod):
```json
{
  "message": "You have logged in successfully",
  "data": {
    "id": "6a7ed45e0518fda152a2fb8b",
    "first_name": "Guest#8815403",
    "last_name": null,
    "picture": null,
    "avatar_id": 0,
    "totalCoins": 0,
    "totalTickets": 0,
    "totalXp": 0,
    "totalDriftScore": 0,
    "rank_text": "SALIK",
    "rank_id": 6,
    "level": 1,
    "level_target": 300,
    "currentBase_XP": 0,
    "xpFillImage_Percentage": 0,
    "tutorial_progress": 0,
    "live_status": 0,
    "providers": [3]
  },
  "access_token": "...",
  "refresh_token": "..."
}
```

**Unity today:** store `data.id` as mongo user id and use it in URLs/payloads.

Other auth routes (all tested PASS on prod unless noted):

| Method | URL | Body (summary) |
|--------|-----|----------------|
| POST | `/auth/login/google` | `{ auth_code, primaryPlatform? }` |
| POST | `/auth/login/facebook` | `{ access_token, primaryPlatform? }` |
| POST | `/auth/login/apple` | `{ identity_token, first_name?, last_name?, primaryPlatform? }` |
| POST | `/auth/link/provider` | provider-specific |
| POST | `/auth/unlink/provider` | `{ authType: 0\|1\|2 }` |
| GET | `/auth/refresh` | Bearer refresh token |
| GET | `/auth/logout` | Bearer access token |

---

## 4. User profile (main / production)

| Method | URL | Auth | Input | Response |
|--------|-----|------|-------|----------|
| GET | `/user/find/:id` | Yes | Path `:id` = **mongo ObjectId** | `{ data: { id: mongoId, ...profile } }` |
| GET | `/user/search` | Yes | Query `text`, `limit`, `page` | `{ data: [{ id: mongoId, ... }], total, page, limit }` |
| PATCH | `/user/update/:id` | Yes | Path mongo id + body `{ firstName?, lastName?, picture?, avatarId?, liveStatus?, tutorialProgress?, fcmToken? }` | `{ message, data: { id: mongoId, ... } }` |
| DELETE | `/user/delete/me` | Yes | — | deletion request message |

**Prod probe:** `GET /user/find/:mongoId` → 200; `GET /user/find` (no id) → 404.

---

## 5. Game settings (main / production)

| Method | URL | Input | Response |
|--------|-----|-------|----------|
| GET | `/game-setting/find/:id` | Setting doc mongo id | raw setting |
| GET | `/game-setting/user/:id` | **User mongo id** in path | `{ data: { id, user_id: mongoId, gameplay, controls, graphics, sound } }` |
| PATCH | `/game-setting/update/:id` | Setting doc mongo id + partial settings body | success message |

**Prod probe:** `GET /game-setting/user/:mongoUserId` → 200 with `user_id` field present.

---

## 6. Friends (main / production)

### HTTP

| Method | URL | Input | Response |
|--------|-----|-------|----------|
| POST | `/friend-req/create` | `{ senderId: mongoId, receiverId: mongoId }` | 201 |
| GET | `/friend-req/friend/requests?type=sent\|received` | query type | request list; profiles use mongo ids |
| GET | `/friend-req/find/:id` | request mongo id | request doc |
| PATCH | `/friend-req/update/:id` | status update | 200 |
| DELETE | `/friend-req/delete/:id` | request mongo id | 200 |
| GET | `/friend-req/friends/status` | — | `{ data: [{ id: mongoId, ... }] }` |
| GET | `/friend-req/friend/remove/:friend_id` | **Friend mongo id** in path | unfriend message |

**Prod:** all friend HTTP routes above tested PASS.

### Socket (main / production)

Connect: namespace `/socket`, token in `auth.token`.

| Event (client → server) | Payload | Notes |
|-------------------------|---------|-------|
| `friend:request:send` | `{ sender_id: mongoId, receiver_id: mongoId }` | Both required, mongo ObjectId |
| `friend:request:accept` | `{ requestId: mongoId }` | |
| `friend:request:reject` | `{ requestId: mongoId }` | |
| `friend:online:get` | none | |
| `undermaintainance:get-status` | `{ version: "123" }` | numeric string |

| Event (server → client) | Payload (summary) |
|-------------------------|-------------------|
| `message` | `{ status, message?, code? }` |
| `friend:request:received` | `{ request: { id, sender: { id: mongoId, ... } }, message }` |
| `friend:online:snapshot` | `{ version, onlineCount, totalFriends, friends: [{ id: mongoId, ... }] }` |
| `friend:presence:changed` | `{ version, online?, friend: { id: mongoId, ... } }` |
| `undermaintainance:status` | maintenance object or JSON string |
| `friend:list:update` | `{ friendListUpdated: true }` |

**Prod socket test payload for send:**
```json
{ "sender_id": "<mongoUserA>", "receiver_id": "<mongoUserB>" }
```

---

## 7. Leaderboard (main / production)

**`GET /leaderboard/table?period=all&limit=&page=&filter=&mode=`**

Response entries (prod):
```json
{
  "id": "<leaderboardEntryMongoId>",
  "rank": 1,
  "user_id": "6a688381cb493b673bc1cd58",
  "first_name": "...",
  "totalDriftScore": 73317,
  "totalXp": 1983,
  ...
}
```

**`user_id` on main/prod = mongo ObjectId.**

---

## 8. Other Unity-relevant HTTP routes (main — tested PASS on prod)

| Method | URL | Notes |
|--------|-----|-------|
| GET | `/health`, `/greet` | public |
| GET | `/gamemode/findall` | |
| GET | `/car/findall`, `/car/find/:id` | |
| GET | `/playerlevel/findall` | |
| GET | `/recent-player/list` | profile `id` = mongo |
| GET | `/achievement-progress/user` | grouped achievement UI |
| GET | `/store/list?assetType=` | |
| GET | `/inventory/user` | |
| PATCH | `/inventory/user/update` | |
| PATCH | `/car-config/update/car/:carAssetId` | garage loadout — **PASS on prod** |
| GET | `/match-player-data/user` | query room_type, game_mode |
| PATCH | `/match-player-data/update` | |
| GET | `/match-player-data/user-stats` | |
| POST | `/match-history/create` | |
| GET | `/rank-progress/user/:id` | user mongo id — **PASS on prod** |
| POST | `/rank-progress/create` | **PASS on prod** |
| GET | `/user-auth-provider/userAll/:id` | **PASS on prod** |
| GET | `/user-auth-provider/lookup` | **PASS on prod** |
| POST | `/game-open/create` | body includes `user_id: mongoId` |
| GET | `/reward/daily-reward`, `/reward/reward-progress`, `/reward/claim` | |

Full route list: see `main-branch-active-routes.txt`.

---

## 9. Identifier cheat sheet (main / production)

| Field / param | Type on main |
|---------------|--------------|
| Login `data.id` | Mongo ObjectId |
| JWT `user_id` | Mongo ObjectId |
| `/user/find/:id` path | Mongo ObjectId |
| `/user/search` → `id` | Mongo ObjectId |
| Leaderboard `user_id` | Mongo ObjectId |
| Friend list `id` | Mongo ObjectId |
| Socket `sender_id`, `receiver_id` | Mongo ObjectId |
| Socket `friend.id` in presence | Mongo ObjectId |
| `/friend-req/friend/remove/:friend_id` | Mongo ObjectId |
| `/game-setting/user/:id` path | Mongo ObjectId |
| Game-setting response `user_id` | Mongo ObjectId |

---

## 10. Raw artifacts

- `production-main-test-rerun.txt` — full live test output
- `api-contract-compare.json` → section `"prod"`
- `main-branch-active-routes.txt` — 121 routes from `main` git ref
