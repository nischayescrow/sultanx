# M07 Inbox and push notifications

Backend branch `gdd-build`. Decision N2: the game backend owns push (device tokens, category preferences, caps, quiet hours, Ramadan window, kill switch, BullMQ scheduling); `firebase-admin` sends through FCM. No Firebase Remote Config, Firestore, Cloud Functions or In-App Messaging.

The shipped Unity client keeps working without an update: every change is a new route or an optional field. The Inbox API (`/v1/notif/inbox`) is unchanged except for new message types.

Rules: Notifications (Rules R7–R20, Catalog, Triggers, Copy, Guardrails, Permission, Architecture, Data Model, API), Settings R3, Ashish 2026-10-22 (O2 extra Inbox types, red dot).

## 1. Device tokens

`POST /v1/notif/tokens` (60/min). `token` = the device's **Firebase Installation ID** (`FirebaseMessaging.RegistrationReceived` → `InstallationId`; the old registration token is deprecated). Call after the OS permission is granted and whenever the ID changes. Multi-device: one row per token; a token moves to the account that registers it.

```json
{ "token": "string", "platform": "android | ios", "app_version": "string", "tz_name": "string", "tz_offset_min": "number", "permission": "granted | denied | provisional | undetermined" }
```

```json
{ "token": "cX9a1b2C3d4E5f6G7h8I9j", "platform": "android", "app_version": "1.4.0", "tz_name": "Asia/Riyadh", "tz_offset_min": 180, "permission": "granted" }
```

Response: `{ "data": { "ok": true } }`. `token` 20–4096 chars; `tz_name` an IANA zone; `tz_offset_min` −720…840 (minutes east of UTC); everything but `token` and `platform` optional.

`DELETE /v1/notif/tokens` with `{ "token": "string" }` on sign-out. Response `{ "data": { "ok": true, "removed": "boolean" } }`.

The server deletes a token when FCM answers UNREGISTERED (registration token or Installation ID) / INVALID, and after 90 days unseen. After an app reinstall the FID changes: register the new one.

## 2. Session-start time zone

`POST /play-sessions` now also accepts the device zone (both optional). Send them on cold start and resume; local-time pushes (quiet hours 23:00–09:00, 12:00 / 19:00 slots) use it.

```json
{ "reason": "cold_start", "tz_name": "Asia/Riyadh", "tz_offset_min": 180 }
```

## 3. SET-07 preferences (server-side)

`GET /v1/notif/preferences` · `PUT /v1/notif/preferences` (30/min). Defaults: push on, all 6 categories on. The server filters every push by these; the Inbox ignores them (System messages always reach the Inbox).

PUT body (all optional; categories partial):

```json
{ "push_enabled": "boolean", "categories": { "economy": "boolean", "progression": "boolean", "liveops": "boolean", "social": "boolean", "monetization": "boolean", "system": "boolean" }, "permission": "granted | denied | provisional | undetermined" }
```

Response (GET and PUT):

```json
{
  "data": {
    "push_enabled": "boolean",
    "permission": "string",
    "categories": [
      { "category": "string", "enabled": "boolean", "example": { "nt": "string", "title": "string", "body": "string", "at": "string | null" } }
    ]
  }
}
```

```json
{
  "data": {
    "push_enabled": true,
    "permission": "granted",
    "categories": [
      { "category": "economy", "enabled": true, "example": { "nt": "NT-033", "title": "Payday, Captain", "body": "Last week you earned 975 RC. Your Weekly Income statement is ready.", "at": "2026-11-02T07:00:00.000Z" } },
      { "category": "social", "enabled": false, "example": { "nt": "NT-017", "title": "Outbid on D 7", "body": "Your bid was passed at {current_bid} RG.", "at": null } }
    ]
  }
}
```

- `categories` always has the 6 rows in this order: economy, progression, liveops, social, monetization, system.
- `example` = the last message that category sent (or would have sent) to this Captain; `at: null` = the catalog example (nothing sent yet). A catalog example may still show `{variable}` placeholders: show the board's sample text instead.
- `permission`: send the OS state when SET-07 opens; when it is not `granted`, show the SET-07b banner ("Open phone settings") and grey the toggles.

## 4. Delivery events

`POST /v1/notif/events` with `{ "send_id": "string", "event": "received | opened | dismissed | deeplink_landed" }` (EV-032…035). `send_id` is in every push `data`. Response `{ "data": { "recorded": "boolean" } }` (false on a repeat).

## 5. Push payload (FCM) and the foreground card

FCM `notification` = title/body (+ image). `data` (strings):

```json
{ "send_id": "string", "nt": "string", "category": "string", "deeplink": "string", "campaign_id": "string", "variant": "string", "cta": "string" }
```

- `campaign_id`, `variant` and `cta` are present only when they apply. `cta` is the in-app card's button text (Copy sheet CTA, English in Phase 1); without it the client shows its own "View".

- Android channel id = `category` (`economy`, `progression`, `liveops`, `social`, `monetization`, `system`). Create the 6 channels at start: `system` high importance, `liveops` default (Architecture). iOS category identifiers are the same strings.
- `deeplink` is `sultanx://{target}` (Architecture router). Unknown route → lobby + a logged warning; never crash.
- **Foreground:** an online Captain also gets socket event `notif:push` with the same `data` keys plus `title`, `body`. Show it as the in-app card; drop the FCM foreground display when the `send_id` was already shown (no double display).

## 6. Inbox

Unchanged routes: `GET /v1/notif/inbox`, `GET /v1/notif/inbox/unread`, `POST /v1/notif/inbox/read` (`{ ids }` or `{ all: true }`), socket `inbox:unread` `{ unread }`.

- **Red dot:** the Lobby Inbox button shows a dot (no count) while `unread > 0` (Ashish 2026-10-22).
- `category` now uses the 6 push category ids (`liveops`, `monetization` added).
- New `type` values (O2; retention 90 days unless noted): `season_ending` (NT-008), `redrop_vote` (NT-013), `rental_expiring` (NT-015), `member_car` (NT-019, life of the account), `earned_edition` (NT-022), `crew_digest` (NT-026), `tournament` (NT-027), `bp_grace` (NT-028).
- `nt` is now set on `refund` (NT-018) and `season_results` (NT-034).
- `season_results` rows carry `vars.rank_name` and `vars.wins` (LOB-08h).
- `treasury_statement` rows carry `vars.from`, `vars.to`, `vars.emergency` (NT-031).
- Auction refunds write an `auction_refund` row for every refunded bid (outbid, close, cancel); auction wins write `auction_result` (`won`).

## 7. What the server sends today

| NT | When | Push | Inbox |
|---|---|---|---|
| NT-008 | Season ends in 7 days / 24 h, 12:00 local, ranked players | ✓ | `season_ending` |
| NT-017 | Outbid on a plate (not a self-raise) | ✓ | `auction_refund` |
| NT-018 | Closes in 1 hour (skipped in quiet hours) · Won · Refund at close | ✓ | `auction_result` / `auction_refund` |
| NT-031 | Prosperity change live (season boundary or emergency hotfix), Captains active in 30 days | — | `treasury_statement` |
| NT-033 | Monday payday: first 10:00–21:00 window after the Riyadh reset, RC earned last week ≥ 1 | ✓ | — |
| NT-034 | Season day 1 (ranked players) | — | `season_results` |

Admin campaigns can send any push NT to a Mongo segment (SG-01, SG-03, SG-05 today).

Not sent yet (no server event, or no GDD copy): NT-002/011/013/020/021/024/025/026 have no Copy row; NT-004/005/010/012/015/016/019/022/027/028/029/030 wait for their features. NT-001/002 are client local notifications; NT-006/014/016/032 are client in-app cards (NT-014 belongs to the Store pedestal car, M17).

## Unity checklist

- [ ] After FTU-06 grants permission: `POST /v1/notif/tokens` with the **Firebase Installation ID** as `token` (not the deprecated registration token); register again whenever the FID changes; `DELETE` on sign-out.
- [ ] `POST /play-sessions` sends `tz_name` + `tz_offset_min`.
- [ ] 6 Android channels (ids = categories; system high, liveops default).
- [ ] SET-07: GET/PUT preferences; master toggle + 6 toggles with `example`; SET-07b banner when the OS permission is off.
- [ ] Lobby Inbox button red dot from `/unread` + `inbox:unread`; mark-read clears it.
- [ ] LOB-08 list/detail with the retention label (`life` → "Kept for the life of your account", `90d` → "Kept for 90 days"); new types render with the generic layout.
- [ ] `notif:push` → in-app card; dedupe by `send_id`; report `received`/`opened`/`deeplink_landed`.
- [ ] In-app card button text = `cta` from the push `data` / `notif:push`; when it is absent, show the client's own "View".
- [ ] Do not send `xp`/`coins`/totals anywhere; all copy comes from the server.
