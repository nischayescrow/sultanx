# M25 Analytics transport + A/B (EX-026): client changes

Backend branch `Update-Back-as-per-GDD` (da104b5), merged into `main` as 4bdd747. The shipped Unity client keeps working without an update: one route is new (`POST /analytics/client`), and no existing request or response key was added, removed or renamed.

Why the client must call the new route: the server now sends its own events (purchases, currency earn/spend, match end, store events) to GA4 by Measurement Protocol. GA4 only accepts them with the Firebase `app_instance_id` of the player's install, which only the client knows. **A Captain who never sent one stays log-only**, even when the server has GA4 switched on.

## 1. Unity client

### 1.1 `POST /analytics/client` (Bearer)

Send at login and at every session start (app open or resume after a long background). Body:

| Field | Rule |
|---|---|
| `app_instance_id` | Firebase Analytics `FirebaseAnalytics.GetAnalyticsInstanceIdAsync()`. String, 16–64 chars, letters, digits and `-` only. |
| `platform` | `0` = Android, `1` = iOS (same numbers as `devicePlatform` elsewhere). Picks the GA4 stream. |
| `ua_source` | Optional. Install attribution: `creator_x` · `meta` · `organic`. **Stored once**: the first value the server ever receives for this Captain wins; later values are ignored (no error). Send it only once you know it (after first open). |

Unknown fields → 400 (global `forbidNonWhitelisted`). Bad `app_instance_id`, `platform` or `ua_source` → 400. No token → 401.

The server keeps the newest 5 installs per Captain; the most recent call decides which install (and stream) gets the events. Re-sending the same ID only refreshes it. Nothing else is sent or stored: no money values, no device IDs, no names.

Schema:

```json
{
  "app_instance_id": "string",
  "platform": "number",
  "ua_source": "string"
}
```

Example:

```json
{
  "app_instance_id": "1f3a9c0b7e2d4a6f8b1c3d5e7f9a0b2c",
  "platform": 0,
  "ua_source": "organic"
}
```

Response 200. `ua_source` is the stored value (null until one was sent); `ua_source_set` is true only on the call that stored it.

```json
{ "data": { "ua_source": "string | null", "ua_source_set": "boolean" } }
```

```json
{ "data": { "ua_source": "organic", "ua_source_set": true } }
```

Fire and forget: don't block login or the Lobby on it, and don't show an error. Retry on the next session start if it fails.

### 1.2 Souk Catalog tab can now differ per Captain (EX-026)

No new keys. `rail.soukCatalog` (store front, see `m17-store-client-changes.md`) and the Souk Catalog route can now be `false` for one Captain and `true` for another while the A/B test EX-026 runs. The value is stable per Captain. Keep reading `rail.soukCatalog` from each response instead of caching one value for everyone; when it is `false`, hide the Catalog tab.

### 1.3 `GET /config/experiments`

Same response. Minor accounts are no longer left out of store/pricing (LY-03) tests, so more Captains may get LY-03 experiments in `experiments`.

### Unity checklist

- [ ] At login and each session start, `POST /analytics/client` with `app_instance_id` and `platform`; don't block on it, ignore failures.
- [ ] Add `ua_source` to that call once install attribution is known (`creator_x` / `meta` / `organic`); later values are ignored by the server.
- [ ] Don't send any other field (400).
- [ ] Hide the Souk Catalog tab when `rail.soukCatalog` is `false`, per response, not cached for all players.

## 2. Server settings (not Unity)

| Variable | Rule |
|---|---|
| `ANALYTICS_SINK` | `log` (default): events go to the server log only. `ga4`: also to GA4. |
| `GA4_ANDROID_FIREBASE_APP_ID` / `GA4_ANDROID_API_SECRET` | Required when `ANALYTICS_SINK=ga4`, else the server won't start. |
| `GA4_IOS_FIREBASE_APP_ID` / `GA4_IOS_API_SECRET` | Optional. Both or neither, else the server won't start. Unset = iOS Captains' events stay in the log. |

Delivery: in-memory queue (at most 5,000, oldest dropped), batches of 25, retry after 2 s and 8 s, events older than 72 h dropped. Queued events are lost on a server restart.

## 3. Database

- New collection `analytics_users`, unique `userId`: `uaSource`, `uaSourceAt`, `instances[]` (`appInstanceId`, `platform`, `seenAt`, newest first, at most 5). Created on first call; no migration.
- Deleted on account deletion (purge step `analytics`).
