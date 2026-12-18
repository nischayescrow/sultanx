# MF1 Shared staff roles, config admin API (T35), schema fixes: client and admin changes

Backend branch `gdd-build`. The shipped Unity client keeps working without an update. Two payload changes reach it: `ar` may now be `null`, and a new `config:changed` socket event is sent (unknown events are ignored).

Decisions: Module_Plan §7 "Admin decisions (user, 2026-10-22)", M26a, MF1.

## 1. Unity client

### 1.1 `ar` is optional (Phase 1 is English only)

Admin texts in `maintenance` (scheduled/emergency message), `lobby` (mode-off message) and `prosperity` (Treasury Statement) may have `ar: null`.

- `GET /config/client?lang=ar` already picks the text on the server: when `ar` is empty it now serves `en` (`maintenance.message`, `client.message`, `modes[].message`).
- The socket event `maintenance:status` carries both languages: `message: { "en": "string", "ar": "string | null" }`. Show `en` when `ar` is null or empty.

Example (`maintenance:status`, English only):

```json
{
  "event": "emergency",
  "phase": "active",
  "kind": "emergency",
  "id": "01JC4Z9X7M8N2P3Q4R5S6T7V8W",
  "start_at": "2026-11-01T22:00:00.000Z",
  "eta": null,
  "message": { "en": "Down for an upgrade", "ar": null },
  "warning_s": 300,
  "server_time": "2026-11-01T22:00:01.000Z"
}
```

### 1.2 Maintenance banner lead time

New `maintenance.banner_lead_s` (config value, seconds, 300…3,600, default 3,600). **BF80 (Maintenance & Version #1): the banner shows 1 hour before the start, never earlier.** A saved `null` (the old "from the moment it is scheduled") or a value above 3,600 (up to 30 days before BF80) loads as 3,600; `POST …/maintenance/schedule` clamps the same way, so an older admin build keeps working. Before `start_at − banner_lead_s` the window is not shown: `maintenance.phase` is `none` and `client.upcoming_maintenance` is `false`. When the lead time starts, the server pushes `maintenance:status` with `event: "scheduled"`, `phase: "scheduled"`. No client change: the client already shows the banner on `phase: "scheduled"`.

### 1.3 New socket event `config:changed` (version policy)

Sent to every client when the version policy (MSV, recommended, latest, store URLs) changes. The update gates are per build, so the event carries no verdict: refetch `GET /config/client?build=<build>`.

Schema:

```json
{ "key": "string", "version": "number", "server_time": "string" }
```

Example:

```json
{ "key": "version_policy", "version": 7, "server_time": "2026-11-01T09:00:00.000Z" }
```

Optional: until the client listens, the 5-minute config refresh picks the change up.

### 1.4 Season names

`seasons.list[]` may carry an optional `name: { "en": "string", "ar": "string | null" }` (e.g. "Ramadan season", set on ADM-41). Absent when no name is set. Show `en` while `ar` is empty.

### 1.5 Win streak: a draw keeps it (decision 2026-10-22)

Rank_Algorithm Formulas #7 + R28, Drift Duel R13, Mission Machine SR6: a draw keeps the win streak (no reset, no extension); only a loss, a quit or a new session resets it. The server rule is in place (`duelStreakAfterMatch`, SR6 evaluator). Today's settle has no draw outcome, so nothing changes until the match settle sends one (G01).

### 1.6 Not changed for the client

`GET /config/client` keeps every key. The bot-fill wait is not served to the client (the server sets `bot_fill_at` on the match ticket, as before).

## 2. Admin website (`GDD-Admin`)

### 2.1 Shared role enum (M26a)

`users.role`: ADMIN 1 · LIVE_OPS 2 · DESIGN 3 · MARKETING 4 · VIEWER 5 · LEAD 6 · SUPPORT 7.

- Roles 4–7 are staff: hidden from player lists, like 1–3.
- MARKETING, VIEWER and SUPPORT have **no** game admin rights (403 on every game admin route).
- LEAD (Live Ops manager) may only read config (T35 reads) and approve.
- Audit rows record the role name (`MARKETING`, `VIEWER`, `LEAD`, `SUPPORT` added).

### 2.2 Staff auth bridge

The game accepts the admin's staff tokens as they are: both backends use `ACCESS_TOKEN_SECRET` and the same Redis session `driftgame:sessions:<userId>` (fields `session_id`, `status`, `expiresAt`). The admin calls game routes with the signed-in staff member's own Bearer token. Keep `ACCESS_TOKEN_SECRET`, `MONGODB_URI` and `REDIS_*` equal in both `.env` files.

Note: one session per user. A staff member who signs in to the game app with the same account ends the admin session.

### 2.3 Generic config admin API `config/admin/:key` (T35)

Every write (draft, validate, approve, activate, rollback) writes an `admin_audit_log` row; reads (`GET`) do not, since the log records changes (Lobby Config rule 9). `GET config/admin/app-status` is not audited either. Bodies are zod-validated (400 `INVALID_BODY` with `issues`).

| Route | Who | What |
|---|---|---|
| `GET /config/admin` | 1, 2, 3, 6 | Every key: `description`, `editors`, `approval_rules`, `active_version`, `drafts` |
| `GET /config/admin/:key` | 1, 2, 3, 6 | `active` (with payload) + `drafts` |
| `GET /config/admin/:key/history?limit=20&page=1` | 1, 2, 3, 6 | Versions newest first: `{ data, total }` |
| `GET /config/admin/:key/versions/:version` | 1, 2, 3, 6 | One version with payload |
| `POST /config/admin/:key/validate` `{ payload }` | editors | `{ valid: true, approval_required }` or `{ valid: false, issues }`; writes nothing |
| `POST /config/admin/:key/drafts` `{ payload, reason? }` | editors | New draft version (201) |
| `POST /config/admin/:key/versions/:version/approve` `{ reason? }` | 1, 6 | LEAD sign-off on a draft or retired version |
| `POST /config/admin/:key/versions/:version/activate` `{ reason? }` | editors | Draft goes live |
| `POST /config/admin/:key/rollback` `{ version, reason? }` | editors | A retired version goes live again |

- **Editors** = the key's registry `editors` + ADMIN. Prosperity is now LIVE_OPS (was DESIGN). A role that is not an editor gets 403 `CONFIG_NOT_EDITOR`.
- **LEAD approval** (409 `CONFIG_APPROVAL_REQUIRED` with `reason` until approved): every `prosperity` and `rank` change; `lobby` when a ranked switch (Royal Chase, DHC Mini) turns on; `ab` when a High-tier experiment is added or changed. There is no price key yet; it gets the same rule when it is added.
- `activate` on a retired version → 409 `CONFIG_USE_ROLLBACK`; `rollback` of a non-retired one → 409 `CONFIG_NOT_RETIRED`. Unknown key → 404.
- Activation clears the caches, publishes `config:changed` (Redis), so `/config/client` serves a new ETag at once. `maintenance` and `version_policy` also push to clients (§1.2, §1.3).
- The dedicated routes stay for everyday edits: `GET config/admin/app-status`, `PATCH config/admin/version-policy`, `POST …/version-policy/releases`, `POST/DELETE …/maintenance/schedule`, `POST …/maintenance/emergency`, `POST …/maintenance/end`.

Version schema:

```json
{
  "key": "string",
  "version": "number",
  "status": "draft | active | retired | default",
  "payload": "object",
  "created_by": "string | null",
  "created_at": "string | null",
  "activated_by": "string | null",
  "activated_at": "string | null",
  "retired_at": "string | null",
  "reason": "string | null",
  "approved_by": "string | null",
  "approved_at": "string | null",
  "approval_reason": "string | null",
  "approval_required": "string | null"
}
```

### 2.4 Wallet credit `POST /wallet/admin/credit` (ADMIN only)

Replaces the admin's direct balance write. Runs the ledger policy (source `admin`), is idempotent per key, and writes an audit row (`target: wallet:<userId>:<RC|RG>`, old → new balance, reason).

Body schema:

```json
{ "user_id": "string", "currency": "RC | RG", "amount": "number", "reason": "string", "idempotency_key": "string" }
```

Example:

```json
{ "user_id": "6a1f0c2b9e4d7a0012345678", "currency": "RG", "amount": 50, "reason": "Ticket 123: store outage", "idempotency_key": "tkt-000123" }
```

Response: `{ "data": { "transactionId", "currency", "direction", "amount", "balanceBefore", "balanceAfter", "idempotentReplay" } }`. 400 bad body, 403 not ADMIN, 404 unknown player.

### 2.5 Plate auctions: close early / cancel (ADM-14)

`POST /plate-auction/admin/:id/close` and `POST /plate-auction/admin/:id/cancel` (ADMIN, LIVE_OPS; audited). They run under the auction lock in the game: close grants the lease to a reserve-meeting leader and refunds every other escrowed bid; cancel refunds every escrowed bid. Refunds go through the ledger (source `refund`, key `plate-auction:refund:<bidId>`), so the admin never writes RG. Response: `{ "data": <auction> }`; 400 when the auction is not live (close) or already ended (cancel); 409 while a bid holds the lock.

### 2.6 Schema changes the admin forms must follow

| Key | Change |
|---|---|
| `maintenance` | `message.ar` optional (null); new `banner_lead_s` (int 300…3,600; BF80: null or larger = 3,600). `POST …/maintenance/schedule` also takes `banner_lead_s`. |
| `lobby` | `bot_fill_wait_s` moved into `modes.drift_duel / elimination / royal_chase / dhc_mini / dhc_long` (int 0…300, default 30). Top-level `bot_fill_wait_s` and every `queue_timeout_s` are removed (400 if sent). `modes.*.message.ar` optional. |
| `prosperity` | `changes[].statement.ar` and `disclosure.ar` optional. Editors: LIVE_OPS. |
| `ab` | `experiments[].risk_tier`: `low` / `medium` / `high` / null. |
| `season_calendar` | `seasons[].name` optional: `{ en, ar \| null }`. |

Missing or blank `ar` is stored as `null`.

### 2.7 Migration

`migrations/20261022065035-mf1ConfigLobbyMaintenance.js` adds one active version each to `lobby` (per-mode bot-fill = the old global value) and `maintenance` (`banner_lead_s: null`). Idempotent; `down` restores the old versions. Until it runs, the server reads an old-shape `lobby` in the new shape.

## Unity checklist

- [ ] `maintenance:status`: show `message.en` when `message.ar` is null or empty (`AppShellFlow.OnMaintenanceEvent`).
- [ ] Config-served texts (`maintenance.message`, `modes[].message`, Prosperity text if shown) fall back to EN when empty.
- [ ] Optional: on socket `config:changed`, refetch `GET /config/client?build=`.
- [ ] No other change: `banner_lead_s` is handled by the server (`phase`).
