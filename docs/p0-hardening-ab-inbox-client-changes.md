# P0 hardening, A/B config and Inbox: client changes

Backend branch `gdd-build`. Every change is additive: the shipped Unity client keeps working without an update. The routes it uses today are listed in §1 and §2.

## 1. POST versions of state-changing GETs (P0.2.7.2)

The GET forms still work for the shipped client. New clients should call the POST form. The GETs will be retired after a minimum-version bump.

| Legacy (still works) | New | Body | Response |
|---|---|---|---|
| `GET /reward/claim?isBumper=true\|false` | `POST /reward/claim` | `{ "isBumper": boolean }`, optional (default `false`) | unchanged |
| `GET /friend-req/friend/remove/:friend_playerId` | `POST /friend-req/friend/remove/:friend_playerId` | none | unchanged |
| `GET /auth/refresh` (refresh token as `Authorization: Bearer`) | `POST /auth/refresh` (same header) | none | unchanged |
| `GET /auth/logout` | `POST /auth/logout` | none | unchanged |

Unity sends `Content-Type: application/json` on every call. An empty POST body is accepted.

## 2. Stricter input (P0.2.7.4)

- `isBumper` (GET query or POST body) must be `true` or `false`; the query string is case-insensitive. Any other value now returns **400** (it used to mean `false`). The shipped client sends `"true"`/`"false"` (`RewardManager.cs:323/328`), so it is unaffected.
- `POST /missions/claim` takes `{ "missionId": integer ≥ 0 }`. A missing or text id, or an extra field, returns **400**. The shipped client does not call this route.
- `GET /user/search?text=&limit=&page=`: `limit` is capped at 100 and `page` at 100. Missing or invalid values fall back to page 1 × 100, as before.
  - **Unity bug:** `ApiHandler.cs` builds `limit={resultLimit}}}`. In a C# interpolated string `}}` is a literal `}`, so the client sends `limit=20}`. The server treats that as invalid and returns page 1 × 100. That has always been the behaviour, so search still works.
  - Fix in Unity: `limit={resultLimit}`, and escape `text` with `UnityWebRequest.EscapeURL(srch)`. After the fix, the requested limit and page are honoured.

## 3. Throttling and headers (P0.2.7.3, P0.2.7.5)

- Signed-in calls are now rate-limited **per player**, not per IP, so Captains behind one carrier NAT no longer share a bucket. Anonymous calls (login, `/config/client`) are still limited per IP. Over the limit: **429**, as before.
- `X-Forwarded-For` / `X-Forwarded-Proto` are only read from a trusted proxy (`TRUST_PROXY`). The client sends neither header, so nothing changes for Unity.
- Every response now has security headers (`X-Content-Type-Options`, `X-Frame-Options`, a CSP, and others). `UnityWebRequest` ignores them.
- Request bodies are capped at 1 MiB (`HTTP_BODY_LIMIT_BYTES`; this was Fastify's default already). Over the cap: **413**.

## 4. A/B experiments: `GET /config/experiments` (P1 T37)

Bearer access token. Returns this player's server-side assignment. Variants are computed on the server, and nothing the client sends changes them. Global holdout players (5 %) get `holdout: true` and no experiments.

Schema:

```json
{
  "data": {
    "registry_version": "number",
    "holdout": "boolean",
    "experiments": {
      "<exp_id>": { "variant": "string", "params": { "<key.path>": "any" }, "paused": "boolean" }
    }
  }
}
```

Example:

```json
{
  "data": {
    "registry_version": 3,
    "holdout": false,
    "experiments": {
      "EX-002": { "variant": "B", "params": { "client.default_controls": "tilt_assist" }, "paused": false }
    }
  }
}
```

- `params` is empty for the control arm and while a test is paused (kill switch). Use the compiled defaults in both cases.
- Param keys are `<config key>.<path>` (`lobby.*`, `club_car_grab.*`, `flags.*`) or `client.*` for client-only display values. Server-side params (lobby, Car Grab) already take effect on the server; the client only shows them.
- On fetch failure or timeout, use compiled defaults and log no exposure (A/B Architecture). The exposure event (EV-039) is not built yet.

## 5. Inbox (P7.18, LOB-08)

All routes need a Bearer access token. Limit: 60 requests/min per player.

### `GET /v1/notif/inbox?cursor=&limit=`

Newest first. `limit` is 1–50 (default 20). `cursor` is the `next_cursor` from the previous page. Titles and bodies come in the session language.

Schema:

```json
{
  "data": [
    {
      "id": "string",
      "type": "string",
      "category": "string",
      "nt": "string | null",
      "title": "string",
      "body": "string",
      "vars": { "<name>": "string | number | boolean | null | { en: string, ar: string }" },
      "deeplink": "string | null",
      "read": "boolean",
      "retention": "string",
      "created_at": "string",
      "expires_at": "string | null"
    }
  ],
  "next_cursor": "string | null",
  "unread": "number"
}
```

Example:

```json
{
  "data": [
    {
      "id": "6716b0f2c9e77a0012ab34cd",
      "type": "receipt",
      "category": "system",
      "nt": "NT-030",
      "title": "Royal Gold pack credited",
      "body": "Your purchase was validated and the Royal Gold is in your balance.",
      "vars": { "credited_rg": 100, "price": "$0.99", "receipt_no": "GPA.3312-5501" },
      "deeplink": "sultanx://inbox",
      "read": false,
      "retention": "life",
      "created_at": "2026-12-04T18:02:11.000Z",
      "expires_at": null
    },
    {
      "id": "6716b0f2c9e77a0012ab34ce",
      "type": "support_reply",
      "category": "system",
      "nt": "NT-029",
      "title": "Support replied · Ticket #48213",
      "body": "We found your purchase and the item is now in your Garage.",
      "vars": { "ticket_no": "48213" },
      "deeplink": "sultanx://support/ticket/48213",
      "read": true,
      "retention": "90d",
      "created_at": "2026-12-04T08:15:00.000Z",
      "expires_at": "2027-03-04T08:15:00.000Z"
    }
  ],
  "next_cursor": null,
  "unread": 1
}
```

- `type`: `receipt`, `subscription_renewal`, `subscription_lapse`, `refund`, `auction_result`, `auction_refund`, `treasury_statement`, `support_reply`, `season_results`, `data_export_ready`, `admin_notice`.
- `category` (for the row label): `system`, `economy`, `progression`, `social`.
- `retention`: `life` (receipts, renewals, refunds, auction results/refunds, Treasury Statements) or `90d` (everything else). Show "Kept for the life of your account." or "Kept for 90 days." (UI 2 detail pane).
- `vars` are the raw values for the detail rows (amounts, receipt no., plate no.). A `{ en, ar }` var is already picked into `title`/`body`. For a detail row, pick the language yourself.
- `deeplink` is a `sultanx://` route for the deep-link router. On an unknown route, go home (Architecture sheet).
- Section grouping (Today / This week / Earlier) is done on the client from `created_at`.

### `GET /v1/notif/inbox/unread`

```json
{ "data": { "unread": "number" } }
```

```json
{ "data": { "unread": 3 } }
```

### `POST /v1/notif/inbox/read`

Body: `{ "ids": ["<id>", ...] }` (1–100 ids) **or** `{ "all": true }`; sending both or neither returns 400. Other players' ids are ignored.

```json
{ "data": { "updated": "number", "unread": "number" } }
```

```json
{ "data": { "updated": 1, "unread": 2 } }
```

Mark-read is a POST, not the `mark_read[]` GET parameter in the Notifications API sheet, because state-changing GETs are being retired (§1).

### Socket: `inbox:unread`

Sent to the player's own socket when a new message arrives or when messages are marked read. Payload: `{ "unread": number }`, e.g. `{ "unread": 4 }`. Use it for the LOB-01 mail badge (LOB-08a/b).

### Not in v1

- Claimable attachments (R20, Inbox v2).
- Message writers. P6 (receipts, subscriptions, auctions, Treasury), P5 (season results) and P8 (support, data export, admin) call `InboxService.write`. Until then the Inbox is empty.
- Arabic copy. Titles and bodies use the English UI 2 drafts for now (Copy rows are still open, UIX-296). Arabic sessions get English until the AR copy is authored. Source texts (support replies, admin notices, Treasury statements) are stored in both languages and served in Arabic already.

## 6. Ops / env (backend only)

| Variable | Default | Note |
|---|---|---|
| `TRUST_PROXY` | `false` | Proxies allowed to set `X-Forwarded-*`: a hop count (`1`) or IPs/CIDRs. `true` is rejected. |
| `HTTP_BODY_LIMIT_BYTES` | `1048576` | Must be ≥ 1024. |
| `SOFT_LAUNCH` | `false` | `true` allows the Elimination position-multiplier A/B test (EL-R15). Set `false` at global launch. |
| `HTTPS_ONLY` | `false` | `true` now also needs `TRUST_PROXY`; the server refuses to start otherwise. |

## Unity checklist

- [ ] Switch `ClaimDailyReward`, unfriend, token refresh and logout to POST (same URLs). For the claim, send `{ "isBumper": true|false }`.
- [ ] Fix `UserSearchCoroutine`: `limit={resultLimit}` (drop the extra `}}`) and `UnityWebRequest.EscapeURL(srch)`.
- [ ] Handle **429** on signed-in calls (now per player) the same way as before.
- [ ] A/B: fetch `GET /config/experiments` after login; keep compiled defaults for control, paused tests and fetch failures.
- [ ] Inbox (LOB-08): list with `cursor` paging, detail rows from `vars`, retention line from `retention`, mark read with `POST /v1/notif/inbox/read`, deep links through the router.
- [ ] Mail badge (LOB-01): `GET /v1/notif/inbox/unread` at boot, then the `inbox:unread` socket event.
