# Main Branch — Full API & Socket Contract Inventory

**Git ref:** `main` @ `c79908912c67618ff411a6cb4a880d26e8c33939`  
**Production server (main deployed):** `http://64.227.171.181:5000`  
**Generated:** 2026-08-14  
**Source:** code audit via `git show main:` (no checkout)  
**Mounted HTTP routes:** **91** (excludes commented/disabled controllers)

Companion files:
- Live prod test: `production-main-test-rerun.txt`
- Route list (regex extract): `main-branch-active-routes.txt`
- Unity diff: `UNITY-FINAL-CHANGES-REPORT.md`

---

## Global HTTP behavior

- No global URL prefix.
- Default auth: `Authorization: Bearer <access-token>`.
- Guard verifies JWT `session_id` + `user_id`, active session, sets `req.user = user_id` (**Mongo User ObjectId**).
- `Public` routes bypass guard.
- Validation: whitelist, strip unknown fields, transform, first error only.
- `ParseMongoIdPipe` = 24-char hex Mongo ObjectId.
- Default status 200; `@HttpCode(CREATED)` → 201.

---

## HTTP routes (all 91)

### Application
| Method | URL | Auth | Input | Response |
|--------|-----|------|-------|----------|
| GET | `/health` | Public | — | `{ status, timestamp }` |
| GET | `/greet` | Public | Query `lang: en\|ar` | localized string |

### Auth
Login response: `{ message, data: UserDocType, access_token, refresh_token }`  
**`UserDocType.id` = Mongo User ObjectId string.**

| Method | URL | Body (summary) |
|--------|-----|----------------|
| POST | `/auth/login/google` | `{ auth_code, primaryPlatform?: 0\|1 }` |
| POST | `/auth/login/facebook` | `{ access_token, primaryPlatform?: 0\|1 }` |
| POST | `/auth/login/apple` | `{ identity_token, first_name?, last_name?, primaryPlatform?: 0\|1 }` |
| POST | `/auth/login/guest` | `{ auth_id, primaryPlatform?: 0\|1 }` |
| POST | `/auth/link/provider` | `{ authType: 0\|1\|2, auth_code? \| access_token? }` |
| POST | `/auth/unlink/provider` | `{ authType: 0\|1\|2 }` |
| GET | `/auth/refresh` | Bearer refresh token |
| GET | `/auth/logout` | Bearer access token |

### User
| Method | URL | Input | Response |
|--------|-----|-------|----------|
| GET | `/user/find/:id` | Path `:id` = User mongo id; query `all?: boolean` | `{ data: Partial<UserDocType> }` |
| GET | `/user/search` | `text`, `limit`, `page` | paginated; `id` = mongo |
| PATCH | `/user/update/:id` | Path user mongo id + profile body | update result |
| DELETE | `/user/delete/me` | — | delete request |

### Game setting
| Method | URL | Input | Response |
|--------|-----|-------|----------|
| GET | `/game-setting/find/:id` | Setting mongo id | `{ data: GameSetting }` |
| GET | `/game-setting/user/:id` | **User mongo id** | `{ data: { id, user_id, gameplay, controls, graphics, sound } }` |
| PATCH | `/game-setting/update/:id` | Setting mongo id + partial settings | update result |
| GET | `/game-setting/seed` | — | seed result |

### Friends (HTTP)
| Method | URL | Input |
|--------|-----|-------|
| GET | `/friend-req/find/:id` | FriendReq mongo id |
| POST | `/friend-req/create` | `{ senderId: mongo, receiverId: mongo, status?: 0\|1\|2 }` |
| PATCH | `/friend-req/update/:id` | partial create |
| DELETE | `/friend-req/delete/:id` | request mongo id |
| GET | `/friend-req/friends/status` | — → `{ data: profiles }` ids mongo |
| GET | `/friend-req/friend/requests` | `type=sent\|received` |
| GET | `/friend-req/friend/remove/:friend_id` | **Friend user mongo id** |

### Leaderboard
| Method | URL | Query | Response |
|--------|-----|-------|----------|
| GET | `/leaderboard/table` | `limit`, `page`, `filter` (0-3), `mode?` | rows include **`user_id: mongo`** |
| GET | `/leaderboard/seed` | — | `{ ok: true }` |
| GET | `/leaderboard/reset` | `period` | `{ ok: true }` |

### Car config (garage)
| Method | URL | Input |
|--------|-----|-------|
| PATCH | `/car-config/update/car/:carAssetId` | numeric car asset id + loadout fields |

### Match
| Method | URL | Notes |
|--------|-----|-------|
| GET/POST/PATCH/DELETE | `/match-history/*` | standard CRUD |
| GET | `/match-player-data/user` | query `room_type`, `game_mode` |
| PATCH | `/match-player-data/update` | body includes `match_id` mongo |
| GET | `/match-player-data/user-stats` | query `game_mode`, `season?` |

### Rank progress
| Method | URL |
|--------|-----|
| GET | `/rank-progress/find/:id` |
| GET | `/rank-progress/user/:id` |
| POST | `/rank-progress/create` |
| PATCH | `/rank-progress/update/:id` |
| DELETE | `/rank-progress/delete/:id` |
| DELETE | `/rank-progress/deleteByUser/:id` |

### User auth provider
| Method | URL |
|--------|-----|
| GET | `/user-auth-provider/find/:id` |
| GET | `/user-auth-provider/userAll/:id` |
| GET | `/user-auth-provider/lookup` |
| POST/PATCH/DELETE | `/user-auth-provider/*` |

### Inventory, store, rewards, catalog, etc.
See full module list in audit — all use mongo ids for user references in client-facing profile fields unless noted.

Key routes:
- `GET /inventory/user`, `PATCH /inventory/user/update`
- `GET /store/list?assetType=`
- `GET /reward/daily-reward`, `/reward/reward-progress`, `/reward/claim`
- `GET /achievement-progress/user`, `/achievement-progress/seed` (Public)
- `GET /game-data/*`, `GET /asset-data/*`
- `POST /game-data-trxn/create` (body `userId` mongo, overwritten by token)
- `POST /game-open/create` (body `user_id` mongo)
- `GET /recent-player/list` — entry `id` = mongo
- `GET /gamemode/findall`, `/car/findall`, `/playerlevel/findall`
- `GET /level-progress/user/popup`, `/level-progress/test`
- `POST /feedback/create`, `GET /feedback-question/findall`
- `GET /challenge/by-mode/:gameModeId`
- `POST /push-notification/send/user/:id`, `/send/all`

**Excluded (not mounted):** Season, Mission, MissionProgress modules; empty Achievement controller; commented auth email routes.

---

## Socket.IO contract (main)

**Namespace:** `/socket`  
**Auth:** `handshake.auth.token` or header `auth` (raw JWT, not Bearer)  
**Room:** `user:<mongoUserId>`

### Client → server

| Event | Payload | Ack |
|-------|---------|-----|
| `undermaintainance:get-status` | `{ version: numeric string }` | `{ ok: true\|false }` |
| `friend:request:send` | `{ sender_id: mongo, receiver_id: mongo }` | `{ ok: true\|false }` |
| `friend:request:accept` | `{ requestId: mongo }` | `{ ok: true\|false }` |
| `friend:request:reject` | `{ requestId: mongo }` | `{ ok: true\|false }` |
| `friend:online:get` | none | `{ ok: true\|false }` |

Note: `sender_id` is validated but server uses `client.data.user`; still required by DTO on main.

### Server → client

| Event | Key fields |
|-------|------------|
| `message` | `{ status, message?, code? }` — 202 connect, 400/401/403/429 errors |
| `undermaintainance:status` | object OR JSON string (dual format) |
| `friend:request:received` | `request.id` mongo; `sender.id` **mongo** |
| `friend:online:snapshot` | `friends[].id` **mongo** |
| `friend:presence:changed` | `friend.id` **mongo** |
| `friend:list:update` | `{ friendListUpdated: true }` |

---

## Identifier summary (main)

| Location | Type |
|----------|------|
| Login `data.id` | Mongo ObjectId |
| JWT `user_id` | Mongo ObjectId |
| `/user/find/:id` | Mongo ObjectId |
| Leaderboard `user_id` | Mongo ObjectId |
| Friend profiles `id` | Mongo ObjectId |
| Socket send `sender_id`, `receiver_id` | Mongo ObjectId |
| Unfriend path `:friend_id` | Mongo ObjectId |
| Game-setting `user/:id` path | Mongo ObjectId |

---

*Full per-DTO field validation details available in subagent audit [Main API inventory](743fccbe-caa7-41a4-bc80-08f3dbd95bc3).*
