# Feature Branch — API & Socket Contract Report

**Branch:** `feature/otherUserProfile` (working tree incl. uncommitted fixes)  
**Local server tested:** `http://localhost:5000`  
**Generated:** 2026-08-14  
**Test logs:** `feature-local-live-test-rerun.txt`, `feature-local-e2e-rerun.txt`, `feature-dto-rerun.txt`  
**Route inventory:** `feature-branch-active-routes.txt` (98 active HTTP routes)

---

## 1. Test summary (feature / local)

| Suite | Result |
|-------|--------|
| Live E2E + socket vs localhost | **29 pass / 10 fail / 39** |
| Local user-api E2E (in-process) | **63 pass / 18 fail / 81** |
| DTO unit tests | **204/204 PASS** |
| Socket unit tests | **38/39 PASS** (controller stub only) |
| Build | **PASS** |

### Live failures vs production-oriented test harness

Most failures are because the harness still calls **main-era URLs** (mongo id in path). Feature branch changed routes.

| Test name | Expected (main) | Got on feature | Reason |
|-----------|-----------------|----------------|--------|
| `GET /user/find/:id` | 200 | 404 | Now `GET /user/find` |
| `PATCH /user/update/:id` | 200 | 404 | Now `PATCH /user/update` |
| `GET /game-setting/user/:id` | 200 | 404 | Now `GET /game-setting/user` |
| `POST /friend-req/create` | 201 | 404 | Route removed — use socket |
| `GET /user-auth-provider/userAll/:id` | 200 | 404 | Controller empty |
| `PATCH /car-config/update/car/1` | 200 | 404 | Route removed |
| `POST /game-open/create` | 201 | 400 | Body sends mongo `user_id` but login id is now playerId |

### Socket on feature — PASS (with new contract)

- Connect, maintenance, friend online, send, accept, unfriend HTTP after accept — all PASS
- `friend:request:send` succeeds with **playerId-only** payload in current implementation

---

## 2. Global rules (feature branch)

| Item | Value |
|------|-------|
| Base URL (local) | `http://localhost:5000` |
| Socket namespace | `/socket` (unchanged) |
| JWT `user_id` | Still **Mongo ObjectId** internally |
| Public user id in client responses | **`data.id` = 10-digit `playerId`** string |
| `req.user` on server | Mongo ObjectId from token |

---

## 3. Auth — login response (feature sample)

**`POST /auth/login/guest`**

Response (observed local):
```json
{
  "message": "You have logged in successfully",
  "data": {
    "id": "6083826634",
    "first_name": "Guest#0196748",
    ...
  },
  "access_token": "...",
  "refresh_token": "..."
}
```

**Change:** `data.id` is **10-digit playerId**, not mongo id.  
JWT still contains mongo `_id` in `user_id` claim — Unity must not parse JWT for display id; use `data.id`.

---

## 4. User profile (feature)

| Method | URL | Auth | Input | Response |
|--------|-----|------|-------|----------|
| GET | `/user/find` | Yes | **No path id** — uses token | `{ data: { id: playerId, ... } }` |
| GET | `/user/search` | Yes | Query `text`, `limit`, `page` | `{ data: [{ id: playerId, ... }], total, page, limit }` |
| PATCH | `/user/update` | Yes | Body only (no path id) | `{ message, data: { id: playerId, ... } }` |
| DELETE | `/user/delete/me` | Yes | — | same as main |

**Local probe:** `GET /user/find` → 200; `GET /user/find/:playerId` → 404.

---

## 5. Game settings (feature)

| Method | URL | Input | Response |
|--------|-----|-------|----------|
| GET | `/game-setting/user` | token only | `{ data: { id: mongoSettingId, gameplay, controls, graphics, sound } }` — **no `user_id` field** |
| PATCH | `/game-setting/update/:id` | setting doc mongo id | unchanged |
| GET | `/game-setting/seed` | admin seed | unchanged |

**Removed:** `GET /game-setting/find/:id`, `GET /game-setting/user/:mongoId`

**Local probe:** `GET /game-setting/user` → 200 without `user_id`; old path → 404.

---

## 6. Friends (feature)

### HTTP (changed)

| Method | URL | Status on feature |
|--------|-----|-------------------|
| GET | `/friend-req/friends/status` | Active — `{ data: [{ id: playerId, ... }] }` |
| GET | `/friend-req/friend/requests?type=` | Active |
| GET | `/friend-req/friend/remove/:friend_playerId` | Active — path is **10-digit playerId** |
| POST | `/friend-req/create` | **REMOVED (404)** |
| PATCH | `/friend-req/update/:id` | **REMOVED** |
| GET | `/friend-req/find/:id` | **REMOVED** |
| DELETE | `/friend-req/delete/:id` | **REMOVED** |

Use **socket only** for send/accept/reject.

### Socket (feature)

| Event | Payload (feature) |
|-------|-------------------|
| `friend:request:send` | `{ "receiver_id": "1234567890" }` — **10 digits only**, no `sender_id` |
| `friend:request:accept` | `{ "requestId": "<mongoRequestId>" }` — unchanged |
| `friend:request:reject` | `{ "requestId": "<mongoRequestId>" }` — unchanged |
| `friend:online:get` | unchanged |
| `undermaintainance:get-status` | unchanged |

| Server event | Change |
|--------------|--------|
| `friend:request:received` | `sender.id` = **playerId** |
| `friend:online:snapshot` | each friend `id` = **playerId** |
| `friend:presence:changed` | `friend.id` = **playerId** |
| `friend:list:update` | unchanged |

**Example send (feature):**
```json
{ "receiver_id": "5523174089" }
```

---

## 7. Leaderboard (feature)

**`GET /leaderboard/table`** — same query params.

Entry `user_id` is now **playerId** (10-digit string), not mongo id.

---

## 8. Routes removed on feature (Unity may still call these)

From `route-diff-main-to-feature.txt`:

| Removed route | Prod today | Feature |
|---------------|------------|---------|
| `PATCH /car-config/update/car/:carAssetId` | 200 | **404** |
| `POST /friend-req/create` | 201 | **404** |
| `GET /friend-req/friend/remove/:friend_id` (mongo) | 200 | **404** — use `:friend_playerId` |
| `GET /rank-progress/user/:id` | 200 | **404** |
| `POST /rank-progress/create` | 201 | **404** |
| `GET /user-auth-provider/userAll/:id` | 200 | **404** |
| `GET /user-auth-provider/lookup` | 200 | **404** |
| `GET /user/find/:id` | 200 | **404** |
| `PATCH /user/update/:id` | 200 | **404** |
| `GET /game-setting/user/:id` | 200 | **404** |

Controllers with **zero active routes** on feature: `car-config`, `rank-progress`, `user-auth-provider`.

---

## 9. Routes added/changed on feature

| Route | Notes |
|-------|-------|
| `GET /user/find` | token-based profile |
| `PATCH /user/update` | token-based update |
| `GET /game-setting/user` | token-based settings |
| `GET /friend-req/friend/remove/:friend_playerId` | unfriend by playerId |

---

## 10. Identifier cheat sheet (feature)

| Field / param | Type on feature |
|---------------|-----------------|
| Login `data.id` | **playerId** (10 digits) |
| JWT `user_id` | Mongo ObjectId (internal) |
| `/user/find` | no id param |
| `/user/search` → `id` | playerId |
| Leaderboard `user_id` | playerId |
| Friend list `id` | playerId |
| Socket `receiver_id` | playerId |
| Socket `friend.id` | playerId |
| `/friend-req/friend/remove/:friend_playerId` | playerId |
| Game-setting response | no `user_id` field |
| Setting doc `id` | still mongo ObjectId |
| Friend request `requestId` | still mongo ObjectId |
| Match/transaction mongo `_id` fields | unchanged |

---

## 11. Deploy requirement

Before production deploy of this branch:

1. Run migration `20260814070000-backfillUniquePlayerIds.js`
2. Ensures every user has unique 10-digit `playerId`
3. Flushes Redis `userData:*` cache

---

## 12. Raw artifacts

- `feature-local-live-test-rerun.txt`
- `feature-local-e2e-rerun.txt`
- `feature-dto-rerun.txt`
- `api-contract-compare.json` → section `"local"`
- `feature-branch-active-routes.txt`

Detailed per-route DTO inventory: see working-tree analysis in session (68 client-facing routes documented).
