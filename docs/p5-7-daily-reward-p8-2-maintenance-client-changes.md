# Daily Reward calendar (P5.7) and Maintenance & version control (P8.2): client changes

Backend branch `gdd-build`. The shipped Unity client keeps working without an update; §1.5 and §2.6 list what changes for it.

## 1. Daily Reward weekly calendar (P5.7, T27)

The calendar follows the Daily_Reward GDD:

- The day is the Asia/Riyadh weekday: Monday = Day 1 … Sunday = Day 7. Only today's reward can be claimed. A missed day is lost. The reset is at Riyadh midnight.
- Fixed days:
  - Day 1: 50 RC.
  - Day 2: 1.5× LXP boost for 2 h.
  - Day 4: 100 RC.
  - Day 6: 200 RC and a 2× LXP boost for 4 h.
- RC goes through the ledger (source `daily_bonus`) and is multiplied by the Prosperity Index.
- Rotating days 3 and 5 give a cosmetic. Day 7 gives the week's exclusive cosmetic, which is never sold.
- **New (M04):** a rotation item the player already earned on an earlier loop is not granted again. The claim still counts (RC/boost days are unaffected); the item comes back with `status: "already_owned"`.
- The rotation for weeks 1–8 is server data (config key `daily_reward`). It is a free-running loop on the server calendar, not tied to Battle Pass months (DR R12):
  - n = whole weeks since an admin-set anchor Monday + 1; rotation week = `((n - 1) % weeks) + 1`, so week 8 is followed by week 1 (day 57 after the anchor = week 1).
  - While no anchor is set, Days 3/5/7 are **LOCKED** and grant nothing.
  - **Changed (M04, Delta B1):** this used to stop after the last week (Days 3/5/7 LOCKED, "nothing wraps").
- An LXP boost starts when it is claimed. Only the highest active boost applies; boosts never stack, and a boost never stacks with an LXP Boost weekend: the higher multiplier applies (DR R6, Handoff #15).

### 1.1 `POST /reward/claim`

Bearer access token. Body `{}` (or `{ "isBumper": false }`). Claims today's reward.

- The first claim of the day writes one claim row and one RC ledger row.
- **One claim per day (changed in M04):** a repeat claim the same day returns **400** `{ "code": "DAILY_REWARD_LOCKED" }` with "Today's reward is already claimed. Come back tomorrow." Of parallel requests exactly one gets 200; the rest get that 400. (Before M04 a repeat returned 200 with `idempotent_replay: true`.) A retry of a claim whose grants did not finish completes it and returns 200.
- A day with nothing to claim also returns **400** `DAILY_REWARD_LOCKED` ("There is no reward to claim today."). Today that is Days 3/5/7 with no rotation anchor.
- `idempotent_replay` is always `false` now; it stays in the schema for older clients.

Schema:

```json
{
  "message": "string",
  "data": {
    "claim_id": "string",
    "day_key": "string",
    "day": "number",
    "rotation_week": "number | null",
    "claimed_at": "string",
    "first_claim": "boolean",
    "idempotent_replay": "boolean",
    "rc": { "base": "number", "granted": "number", "prosperity_index": "number | null", "transaction_id": "string | null" },
    "lxp_boost": { "multiplier": "number", "starts_at": "string", "ends_at": "string" },
    "item": {
      "item_id": "string",
      "name": "string",
      "exclusive": "boolean",
      "asset_type": "string | null",
      "asset_id": "number | null",
      "status": "string"
    }
  }
}
```

`rc`, `lxp_boost` and `item` are `null` when the day has none.

Example (Saturday):

```json
{
  "message": "Reward claimed successfully!",
  "data": {
    "claim_id": "6716a9e2c3f1a4b2d8e0c111",
    "day_key": "2026-10-24",
    "day": 6,
    "rotation_week": null,
    "claimed_at": "2026-10-24T09:00:00.000Z",
    "first_claim": false,
    "idempotent_replay": false,
    "rc": { "base": 200, "granted": 200, "prosperity_index": 1, "transaction_id": "6716a9e2c3f1a4b2d8e0c112" },
    "lxp_boost": { "multiplier": 2, "starts_at": "2026-10-24T09:00:00.000Z", "ends_at": "2026-10-24T13:00:00.000Z" },
    "item": null
  }
}
```

- `first_claim: true` means this is the player's first-ever claim: show the FTU-06 / NT-032 notification pre-prompt after the claim animation.
- `item.status`:
  - `granted`: the item is in the inventory now (the rotation entry has a legacy catalog row).
  - `pending_catalog`: the claim is recorded and the item is granted when the PREFIX-### catalog lands (P6.1). Show it as earned.
  - `already_owned`: earned on an earlier loop; nothing is granted. Show "Already owned".
- RC balance: refresh the wallet after a claim (`GET /wallet/balances`). Never add the amounts locally.

### 1.2 `GET /reward/calendar?week=`

Bearer access token. Returns the LOB-03 data.

- `week` (optional, 1–`weeks_available`) is the week selector. Without it you get the current calendar week. The selector always wraps 1…`weeks_available`; there is no "end of rotation".
- When an anchor is set, a selected week maps to its calendar dates in the **current** 8-week loop (the loop that holds this week):
  - past weeks show CLAIMED / MISSED;
  - future weeks show LOCKED.
- Without an anchor, a selected week is a content preview: `preview: true`, every day `LOCKED`, `day_key: null`.

Day `state`:

- `CLAIMED`.
- `MISSED`: a past day not claimed (lost).
- `AVAILABLE`: today, claimable; the CLAIM hero. This state is not in the GDD state list; it fills the "today" slot.
- `TOMORROW`.
- `LOCKED`: later days, and any day with no reward.

Schema:

```json
{
  "data": {
    "server_time": "string",
    "today_key": "string",
    "today": "number",
    "reset_at": "string",
    "rotation_week": "number | null",
    "selected_week": "number | null",
    "weeks_available": "number",
    "preview": "boolean",
    "first_claim_done": "boolean",
    "active_lxp_boost": { "id": "string", "source": "string", "multiplier": "number", "starts_at": "string", "ends_at": "string" },
    "days": [
      {
        "day": "number",
        "day_key": "string | null",
        "state": "string",
        "rc": "number | null",
        "lxp_boost": { "multiplier": "number", "duration_s": "number" },
        "item": { "item_id": "string", "name": "string", "exclusive": "boolean", "asset_type": "string | null", "asset_id": "number | null" },
        "claim_id": "string | null"
      }
    ]
  }
}
```

Example (Wednesday, no anchor yet; Monday claimed, Tuesday missed):

```json
{
  "data": {
    "server_time": "2026-10-21T09:00:00.000Z",
    "today_key": "2026-10-21",
    "today": 3,
    "reset_at": "2026-10-21T21:00:00.000Z",
    "rotation_week": null,
    "selected_week": null,
    "weeks_available": 8,
    "preview": false,
    "first_claim_done": true,
    "active_lxp_boost": null,
    "days": [
      { "day": 1, "day_key": "2026-10-19", "state": "CLAIMED", "rc": 50, "lxp_boost": null, "item": null, "claim_id": "6716a9e2c3f1a4b2d8e0c111" },
      { "day": 2, "day_key": "2026-10-20", "state": "MISSED", "rc": null, "lxp_boost": { "multiplier": 1.5, "duration_s": 7200 }, "item": null, "claim_id": null },
      { "day": 3, "day_key": "2026-10-21", "state": "LOCKED", "rc": null, "lxp_boost": null, "item": null, "claim_id": null },
      { "day": 4, "day_key": "2026-10-22", "state": "TOMORROW", "rc": 100, "lxp_boost": null, "item": null, "claim_id": null },
      { "day": 5, "day_key": "2026-10-23", "state": "LOCKED", "rc": null, "lxp_boost": null, "item": null, "claim_id": null },
      { "day": 6, "day_key": "2026-10-24", "state": "LOCKED", "rc": 200, "lxp_boost": { "multiplier": 2, "duration_s": 14400 }, "item": null, "claim_id": null },
      { "day": 7, "day_key": "2026-10-25", "state": "LOCKED", "rc": null, "lxp_boost": null, "item": null, "claim_id": null }
    ]
  }
}
```

- `lxp_boost` / `item` on a day are `null` when it has none. `rc` is the base RC; the Prosperity Index applies at claim time.
- `active_lxp_boost` drives the LOB-04 pill: `multiplier` and the time left to `ends_at`. Use "1D 04H" above 24 h, then H:MM:SS.
- `item.name` is English until the Arabic names exist (the GDD rotation sheet has EN only).

### 1.3 LXP boosts

A boost is stored at claim time (`lxp_boosts`). The server does not yet multiply match or Training LXP by it: those grants are gameplay code, which is paused. The pill and the claim data are correct; the multiplier takes effect once the LXP grant paths read it.

No-stack guard (M04): `LxpBoostService.multiplierFor(userId, at, eventMultiplier)` returns the highest of the active boost and an LXP Boost weekend multiplier, never their product (2× weekend + 1.5× boost = 2×). The weekend multiplier is passed in when Live Events land (M24). The client shows the server values only; it never multiplies.

### 1.4 Analytics EV-011 `daily_bonus_claim`

The server emits EV-011 once per claim (`day_index`, `reward_type`, `rc`), currently to the server log only: the GA4/BigQuery transport is still open (P8.5.3.1).

- `reward_type` is `rc`, `cosmetic`, or `lxp_boost` for Day 2. The GDD enum lists only rc/cosmetic (open item).
- Until the transport exists, the client may log EV-011 from the claim response: `day_index = data.day`, `rc = data.rc.granted` or 0. Only a 200 is a claim; a 400 is not logged.

### 1.5 Shipped client (legacy, P5.7.5)

- `GET /reward/claim?isBumper=false` and `POST /reward/claim` both run the calendar claim above.
  - The response keeps `message` and adds `data`.
  - The reward now follows the GDD calendar, not the admin `daily-reward` cycle the old screen shows. Mon/Thu/Sat grant ledger RC (`totalRc`), not coins.
  - Same-day repeats return 400 `DAILY_REWARD_LOCKED`, as the old screen expects.
- The legacy bit-mask (`GET /reward/reward-progress`, `GET /reward/daily-reward` `isClaimed`) is still updated for the old screen's current day.
- The bumper (`isBumper=true`) keeps its legacy behaviour while config `daily_reward.legacy_bumper` is `true` (default). Set it to `false` at the client cutover:
  - the bumper claim then returns **410** `{ "code": "BUMPER_REMOVED" }`;
  - `GET /reward/daily-reward` returns `bumper_rewards: null`.

## 2. Maintenance & version control (P8.2)

### 2.1 Version format (P8.2.3.1, decided)

The build number is the integer versionCode, one sequence shared by Android and iOS. `VersionCodeBaker` already keeps iOS Build = Android bundleVersionCode. One MSV / recommended / latest threshold covers both platforms; store URLs are per platform.

### 2.2 `GET /config/client?build=&lang=` (public, call it before sign-in)

No token. Call it during APP-02, before sign-in (MV-R9).

- The `client` block is now returned for **any** build. No per-build row is needed. It is `null` only when `build` is omitted.
- New field on the response: the top-level `maintenance` block.
- New `versions` entries: `version_policy`, `maintenance`.
- ETag / 304 work as before.

Schema (new and changed parts):

```json
{
  "data": {
    "client": {
      "build": "number",
      "update_required": "boolean",
      "update_recommended": "boolean",
      "under_maintenance": "boolean",
      "upcoming_maintenance": "boolean",
      "message": "string",
      "msv": "number | null",
      "recommended": "number | null",
      "latest": "number | null",
      "store_urls": { "android": "string | null", "ios": "string | null" }
    },
    "maintenance": {
      "phase": "string",
      "kind": "string | null",
      "id": "string | null",
      "start_at": "string | null",
      "eta": "string | null",
      "message": "string | null",
      "warning_s": "number"
    }
  }
}
```

Example (build 141, scheduled window in 1 h, AR):

```json
{
  "data": {
    "client": {
      "build": 141,
      "update_required": false,
      "update_recommended": true,
      "under_maintenance": false,
      "upcoming_maintenance": true,
      "message": "صيانة مجدولة",
      "msv": 140,
      "recommended": 142,
      "latest": 142,
      "store_urls": { "android": "https://play.google.com/store/apps/details?id=com.example", "ios": null }
    },
    "maintenance": {
      "phase": "scheduled",
      "kind": "scheduled",
      "id": "01JB2Z8Q4C5V6W7X8Y9Z0A1B2C",
      "start_at": "2026-10-21T00:00:00.000Z",
      "eta": "2026-10-21T02:00:00.000Z",
      "message": "صيانة مجدولة",
      "warning_s": 300
    }
  }
}
```

Client rules:

- `update_required` → APP-03, cannot be dismissed. One button opens `store_urls.android` or `store_urls.ios` (P8.2.7 replaces the `idYOUR_APP_ID` placeholder).
- `update_recommended` → APP-04, dismissible, once per session (MV-R12).
- `maintenance.phase`:
  - `scheduled`: banner and countdown to `start_at`.
  - `warning`: within `warning_s` of the start; APP-06a in the lobby, APP-06b in a race. New matches are paused from here (§2.4): disable PLAY and the mode buttons with "New matches paused — maintenance at [TIME]"; Training stays enabled.
  - `active`: APP-05 with `message` and `eta`, after the current match ends.
  - `kind: "emergency"` → APP-07 first, then APP-05.
- Server time for countdowns: the HTTP `Date` header. It is not in the body, because that would break the ETag.
- The check runs at launch and on the 5-minute refresh, never to block mid-session (MV-R9).

### 2.3 Socket `maintenance:status` (new, to every connected client)

Sent when an admin schedules, cancels, starts an emergency or ends maintenance, and by the server timer at T−5 min and at the start (once per window).

```json
{
  "event": "string",
  "phase": "string",
  "kind": "string | null",
  "id": "string | null",
  "start_at": "string | null",
  "eta": "string | null",
  "message": { "en": "string", "ar": "string" },
  "warning_s": "number",
  "server_time": "string"
}
```

```json
{
  "event": "warning",
  "phase": "warning",
  "kind": "scheduled",
  "id": "01JB2Z8Q4C5V6W7X8Y9Z0A1B2C",
  "start_at": "2026-10-21T00:00:00.000Z",
  "eta": "2026-10-21T02:00:00.000Z",
  "message": { "en": "Scheduled maintenance", "ar": "صيانة مجدولة" },
  "warning_s": 300,
  "server_time": "2026-10-20T23:55:04.000Z"
}
```

- `event` is one of `scheduled`, `warning`, `started`, `emergency`, `ended`, `cancelled`.
- `message` carries both languages (one broadcast for everyone); pick the session language. It is `null` when nothing is planned.

### 2.4 Running matches are never cut

- New match tickets (`POST /matches/tickets`) get **503** `{ "code": "MAINTENANCE" }` from the 5-minute `warning` phase and while maintenance is `active`. **Changed:** this used to start only at `active`.
- Training (`room_kind: "solo"`) is never blocked by maintenance, in any phase.
- A match that is already running finishes and settles normally (APP-06b shows in the race).
- Nothing touches progress, currency or history (MV-R4).

### 2.5 Admin editor API (Admin / Live-Ops only, P8.2.8)

Every change is a new audited config version (old → new, who, when, `reason`). These routes are for DriftGameAdmin, not Unity:

| Route | Body |
|---|---|
| `GET /config/admin/app-status` | — |
| `PATCH /config/admin/version-policy` | `{ msv?, recommended?, latest?, store_urls?: { android?, ios? }, reason? }` (raising `msv` blocks at once: security/economy fixes) |
| `POST /config/admin/version-policy/releases` | `{ build, released_at?, reason? }`: the build becomes `latest` + `recommended` now and the MSV 14 days later (auto job, MV-R10) |
| `POST /config/admin/maintenance/schedule` | `{ start_at, eta?, message: { en, ar }, reason? }` |
| `DELETE /config/admin/maintenance/schedule` | `{ reason? }` (before the start only) |
| `POST /config/admin/maintenance/emergency` | `{ eta?, message: { en, ar }, reason? }` |
| `POST /config/admin/maintenance/end` | `{ reason? }` |

### 2.6 Shipped client (legacy socket)

`undermaintainance:get-status` → `undermaintainance:status` now merges three sources:

- the per-build `masterClientBuildConfig` row;
- the version policy: `updateRequired` when build < MSV, with or without a row;
- active maintenance.

With no row and nothing applying, it still answers 404 `CLIENT_CONFIG_NOT_FOUND`, as before. An MSV bump therefore blocks the shipped client at its next handshake (P8.2.9 cutover).

Legacy push events:

- An emergency also emits `undermaintainance:status` `{ underMaintenance: true }`.
- Ending maintenance emits it with `false`.
- A scheduled start is **not** pushed on the legacy event, so a shipped client is not cut out of a running race.

## Unity checklist

- [ ] Daily Reward screen (LOB-03): read `GET /reward/calendar` and claim with `POST /reward/claim`. Stop using `/reward/daily-reward`, `/reward/reward-progress` and the bumper.
- [ ] Map day `state` to the UI, including `AVAILABLE` for today's CLAIM hero. Week selector: `?week=1..weeks_available`, wrapping (after the last week comes week 1; no "end of rotation" state); handle `preview: true`.
- [ ] After a claim: show `rc.granted`, the boost, or the item (`status: pending_catalog` = earned, granted later; `already_owned` = nothing new). Refresh the wallet from the server.
- [ ] `first_claim: true` → FTU-06 / NT-032 notification pre-prompt.
- [ ] LOB-04 pill from `active_lxp_boost` (time left to `ends_at`).
- [ ] Handle 400 `DAILY_REWARD_LOCKED`: reload `GET /reward/calendar`, which shows today as CLAIMED (repeat) or LOCKED (nothing to claim). Disable Claim after the first tap.
- [ ] AppShell (APP-02): call `GET /config/client?build=<VersionCode>&lang=` before sign-in. Use `client.update_required` → APP-03, `client.update_recommended` → APP-04 once per session, `maintenance.phase` → banner / APP-06a/b / APP-05 / APP-07.
- [ ] Store button uses `client.store_urls` per platform. Remove the `idYOUR_APP_ID` placeholder (`UIController.cs`).
- [ ] Subscribe to socket `maintenance:status` for live changes. Countdowns use the server time (`server_time` on the socket, the HTTP `Date` header on `/config/client`).
- [ ] Handle 503 `MAINTENANCE` on a match ticket. Block PLAY and the mode buttons from `warning`; keep Training enabled.
- [ ] EV-011: log from the 200 claim response until the server transport exists.
