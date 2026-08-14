# DriftGame — Full Test & Production Comparison Report

**Branch:** `feature/otherUserProfile` (commit `b791838` + uncommitted local fixes)  
**Generated:** 2026-08-14  
**Production baseline:** `http://64.227.171.181:5000`  
**Local test target:** `http://localhost:5000` (running branch code)

---

## Executive summary

| Area | Result |
|------|--------|
| TypeScript build | **PASS** |
| DTO unit tests | **204/204 PASS** (28 suites) |
| Socket unit tests | **38/39 PASS** (1 placeholder failure in `socket.controller.spec.ts`) |
| Local E2E (`npm run test:e2e`) | **119 pass / 24 fail / 12 skip** |
| Production live E2E (`npm run test:e2e:live`) | **37 pass / 2 fail** |
| Prod vs local contract probe | **Completed** — see Section 4 |

**Verdict:** Core `playerId` migration logic is sound (DTO validation, auth mapping, socket resolution). Most E2E failures are **test drift** (tests still call old mongo-id routes/payloads). Several **route removals** on this branch are breaking vs production and need Unity alignment before deploy.

---

## 1. Test results detail

### 1.1 DTO unit tests — PASS (204/204)

All validation specs pass, including updated socket DTO:
- `FriendRequestSendDto`: `receiver_id` must match `/^\d{10}$/`
- `FriendRequestRespondDto`: `requestId` still mongo ObjectId

Report: `backend/scripts/seed-output/test-dto-report.txt`

### 1.2 Socket unit tests — 38/39 PASS

| Suite | Result |
|-------|--------|
| `socket-events.dto.spec.ts` | PASS |
| `socket.gateway.spec.ts` | PASS |
| `socket.service.spec.ts` | PASS |
| `socket.controller.spec.ts` | **FAIL** — missing mock providers (pre-existing stub test) |

Report: `backend/scripts/seed-output/test-socket-unit-report.txt`

**Socket events covered by unit tests:**
- `friend:request:send` — validates payload, delegates to service
- `friend:request:accept` / `friend:request:reject` — mongo `requestId`
- `friend:presence:changed` — emits `friend.id` as **playerId**
- `friend:online:get` / `friend:online:snapshot`
- `undermaintainance:get-status` / `undermaintainance:status`
- `friend:list:update`

**Production live socket smoke (via `prod-live-api.e2e-spec.ts`):** all socket steps **PASS** on prod using **old mongo-id payloads** (`sender_id` + `receiver_id`). After branch deploy, Unity must switch to new payload (Section 4.3).

### 1.3 Local E2E — 119 pass / 24 fail / 12 skip

Report: `backend/scripts/seed-output/test-e2e-local-report.txt`

#### user-api.e2e-spec.ts summary (by module)

| Module | Pass | Fail | Notes |
|--------|------|------|-------|
| app | 2 | 0 | OK |
| auth | 6 | 1 | Logout test hits `GET /user/find/:id` → 404 (route removed) |
| user | 2 | 4 | Old routes `/user/find/:id`, `/user/update/:id` → 404 |
| game-open | 1 | 1 | Body sends `user_id: playerId` but DTO expects mongo ObjectId |
| game-setting | 0 | 1 | Old route `/game-setting/user/:id` → 404 |
| match-player-data | 0 | 3 | `POST /create` removed; query enum validation stricter |
| friend-req | 3 | 2 | `POST /create` removed on branch |
| inventory | 2 | 1 | `POST /inventory/create` removed |
| rank-progress | 0 | 1 | **All routes removed** from controller |
| achievement | 0 | 1 | `GET /achievement` → 404 (commented out — same on prod) |
| achievement-progress | partial | 2 | BSON error: test uses `primary.userId` (now playerId) as ObjectId |
| game-data-trxn | partial | 1 | Likely downstream of userId format change |
| user-auth-provider | partial | 1 | **All routes removed** from controller |

#### inventory-garage.e2e-spec.ts — 4 FAIL

`PATCH /car-config/update/car/:carAssetId` → **404** because **entire car-config route was removed** from controller on this branch.

#### prod-live-api.e2e-spec.ts (run locally against default URL) — 2 FAIL

Same 2 failures as production run (Section 1.4).

### 1.4 Production live E2E — 37 pass / 2 fail

Report: `backend/scripts/seed-output/test-e2e-live-prod-report.txt`  
Target: `http://64.227.171.181:5000`

| Test | Status | Notes |
|------|--------|-------|
| GET /achievement | **FAIL 404** | Route commented out in codebase (prod + branch) |
| POST /match-player-data/create | **FAIL 404** | Route removed on branch; **also 404 on current prod** |
| All other 37 tests | PASS | Includes socket friend flow with mongo ids |

---

## 2. Branch changes (`feature/otherUserProfile`)

**Commit:** `b791838` — "user _id replaced with player id everywhere"  
**vs main:** 24 files, +227 / −632 lines  
**Uncommitted local fixes:** friend-req, game-setting, leaderboard, socket, user modules + migration `20260814070000-backfillUniquePlayerIds.js`

### 2.1 Core feature — public `playerId`

- New field on User schema: `playerId` — required, unique, 10-digit string
- All **client-facing** `id` / `user_id` fields in responses now return **playerId**, not mongo `_id`
- JWT / internal auth still uses mongo `_id` (`req.user`, token claim `user_id`)
- Migration required before deploy: `backend/migrations/20260814070000-backfillUniquePlayerIds.js`
  - Backfills missing `playerId` for existing users
  - Creates unique index `playerId_1`
  - Backs up to `migration_20260814070000_playerId_backfill_backup`
  - Flushes Redis `userData:*` cache keys

### 2.2 Files changed (committed)

| Module | Change |
|--------|--------|
| `user.schema.ts` | Add `playerId` field |
| `user.service.ts` | Generate playerId on create; map responses; `findUserByPlayerId()` |
| `user.controller.ts` | Profile routes use token user, not path id *(uncommitted: routes renamed to `/find`, `/update`)* |
| `auth.service.ts` | Login/signup responses return `id: playerId` |
| `friend-req.controller.ts` | Unfriend param → `friend_playerId`; HTTP CRUD routes removed |
| `friend-req.service.ts` | Socket send resolves playerId → mongo `_id`; unfriend by playerId |
| `game-setting.controller.ts` | Token-based `GET /game-setting/user`; removed `user_id` from response |
| `leaderboard.service.ts` | Leaderboard row `user_id` = playerId |
| `socket-events.dto.ts` | Send: `{ receiver_id }` only, 10 digits |
| `socket.service.ts` | Presence offline emits `friend.id` as playerId |
| Multiple controllers | Many admin/CRUD/seed routes **removed or commented** (see Section 3) |

---

## 3. Routes removed vs production (breaking if Unity still calls them)

These return **404 on branch** but **200 on production** today:

| Method | Route | Prod | Branch |
|--------|-------|------|--------|
| PATCH | `/car-config/update/car/:carAssetId` | 200 | **404** |
| POST | `/friend-req/create` | 201 | **404** |
| PATCH | `/friend-req/update/:id` | 200 | **404** |
| GET | `/friend-req/find/:id` | 200 | **404** |
| DELETE | `/friend-req/delete/:id` | 200 | **404** |
| POST | `/match-player-data/create` | 404* | **404** |
| GET | `/match-player-data/match/:id` | 200 | **404** |
| POST | `/inventory/create` | 201 | **404** |
| GET | `/rank-progress/user/:id` | 200 | **404** |
| POST | `/rank-progress/create` | 201 | **404** |
| GET | `/rank-progress/find/:id` | 200 | **404** |
| DELETE | `/rank-progress/delete/:id` | 200 | **404** |
| GET | `/user-auth-provider/userAll/:id` | 200 | **404** |
| GET | `/user-auth-provider/lookup` | 200 | **404** |
| GET | `/achievement` | 404 | 404 |

\*Prod live test also got 404 for `POST /match-player-data/create` — may already be unused.

**Unity action:** Confirm which of these are still called. Friend flow should use **socket only** after deploy. Car-config garage updates need a restored route or alternate API.

---

## 4. Production vs branch — Unity contract comparison

Full JSON probe: `backend/scripts/seed-output/api-contract-compare.json`

### 4.1 Auth / login response

| Field | Production | Branch (local) |
|-------|------------|----------------|
| `data.id` | `"6a7ecf540518fda152a2e857"` (24-char mongo) | `"8778073804"` (10-digit playerId) |
| JWT `user_id` claim | mongo ObjectId | mongo ObjectId (unchanged) |
| Other profile fields | Same shape | Same shape |

**Unity:** Store `data.id` as **playerId** for all display, friend lookup, unfriend, socket send. Do **not** use it as mongo ObjectId. Auth header unchanged (Bearer JWT).

### 4.2 HTTP route & response changes

| Feature | Production (today) | After branch deploy |
|---------|-------------------|---------------------|
| Get own profile | `GET /user/find/:mongoId` | `GET /user/find` (Bearer token only) |
| Update profile | `PATCH /user/update/:mongoId` | `PATCH /user/update` (Bearer token only) |
| Game settings | `GET /game-setting/user/:mongoId` | `GET /game-setting/user` (token only) |
| Game settings response | includes `user_id: mongoId` | **no `user_id` field** |
| User search results | `id: mongoId` | `id: playerId` (10 digits) |
| Leaderboard rows | `user_id: mongoId` | `user_id: playerId` |
| Unfriend | `GET /friend-req/friend/remove/:mongoFriendId` | `GET /friend-req/friend/remove/:friend_playerId` (10 digits) |
| Friend list / presence | friend `id` was mongo | friend `id` is **playerId** |

**Probe results (guest login smoke):**

```
PROD  GET /user/find/:mongoId     → 200
PROD  GET /user/find             → 404
LOCAL GET /user/find/:playerId   → 404
LOCAL GET /user/find             → 200

PROD  PATCH /user/update/:mongoId → 200
LOCAL PATCH /user/update          → 200

PROD  GET /game-setting/user/:id  → 200 (+ user_id in body)
LOCAL GET /game-setting/user      → 200 (no user_id in body)
```

### 4.3 Socket events

| Event | Production payload | Branch payload |
|-------|-------------------|----------------|
| `friend:request:send` | `{ sender_id: mongoId, receiver_id: mongoId }` | `{ receiver_id: "1234567890" }` only — **10-digit playerId** |
| `friend:request:accept` | `{ requestId: mongoId }` | unchanged |
| `friend:request:reject` | `{ requestId: mongoId }` | unchanged |
| `friend:presence:changed` | `friend.id` = mongoId | `friend.id` = **playerId** |
| `friend:online:snapshot` | friend ids mongo | friend ids **playerId** |
| `undermaintainance:get-status` | `{ version: "..." }` | unchanged |

**Unity socket migration checklist:**
1. Remove `sender_id` from friend send — server uses authenticated socket user
2. Send `receiver_id` as target user's **playerId** (from search / friend list / profile)
3. Parse all friend `id` fields as **playerId** strings, not ObjectId
4. Unfriend HTTP call: pass **playerId** in URL, not mongo id

### 4.4 Request bodies that still expect mongo ObjectId internally

These DTOs still validate `@IsMongoId()` on `user_id` if sent in body — Unity should **omit** `user_id` and let server set from token:

- `POST /game-open/create` — do not send `user_id: playerId` in body (causes 400)
- Friend HTTP create (removed anyway) — use socket

---

## 5. Issues found (bugs / risks)

### 5.1 Real breaking changes (intentional — Unity must adapt)

- Public user identifier switched mongo → playerId everywhere
- Token-only profile/settings routes (no path user id)
- Socket friend send payload simplified
- Multiple HTTP CRUD routes removed (Section 3)

### 5.2 Test suite drift (not production bugs)

- E2E tests still use `/user/find/:id`, `/user/update/:id`, mongo ids in bodies
- Achievement-progress E2E uses `primary.userId` as ObjectId — fails with playerId login response
- `inventory-garage.e2e-spec.ts` expects car-config route that was removed

### 5.3 Potential deploy risks

| Risk | Detail |
|------|--------|
| Migration not run | Users without `playerId` → login/lookup failures |
| Redis stale cache | Migration flushes `userData:*`; ensure migration runs on deploy |
| Car-config route removed | Garage loadout updates will 404 until route restored |
| Rank-progress / user-auth-provider empty controllers | All endpoints 404 — verify Unity doesn't depend on them |
| `GET /achievement` | Already 404 on prod and branch (controller commented) |

### 5.4 Syntax / build

- **No TypeScript compile errors** (`npm run build` PASS)
- **No DTO validation regressions** (204/204 PASS)

---

## 6. Deploy checklist for backend + Unity

### Backend (before/ during deploy)

1. Run migration: `npm run migrate:up` (or project migrate command) — **`20260814070000-backfillUniquePlayerIds.js`**
2. Verify all users have unique 10-digit `playerId`
3. Confirm Redis user cache flushed by migration
4. Re-evaluate removed routes (car-config, rank-progress, user-auth-provider, friend-req HTTP CRUD) — restore if Unity still needs them

### Unity (must change before/at deploy)

1. Replace all stored mongo user ids from login with **playerId** (`data.id`)
2. Update HTTP calls:
   - `GET /user/find` (no path param)
   - `PATCH /user/update` (no path param)
   - `GET /game-setting/user` (no path param)
   - `GET /friend-req/friend/remove/{playerId}`
3. Update socket:
   - `friend:request:send` → `{ "receiver_id": "<10-digit-playerId>" }`
   - Parse `friend.id` in presence events as playerId
4. Stop sending mongo `user_id` in request bodies where server uses token
5. Leaderboard / search: treat `user_id` / `id` as playerId strings

---

## 7. Report artifacts

| File | Description |
|------|-------------|
| `test-dto-report.txt` | DTO unit test output |
| `test-socket-unit-report.txt` | Socket unit test output |
| `test-e2e-local-report.txt` | Full local E2E output |
| `test-e2e-live-prod-report.txt` | Production live E2E output |
| `api-contract-compare.json` | Prod vs local HTTP probe (guest login + key routes) |
| `compare-api-contracts.cjs` | Re-runnable comparison script |
| `build-report.txt` | Nest build output |

---

*Report generated without code changes per request. Review uncommitted local diffs before merge — they further tighten routes (`/user/find` without `:id`, unfriend without ParseMongoIdPipe).*
