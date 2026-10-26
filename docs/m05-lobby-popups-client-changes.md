# M05 Lobby surfacing popups (LOB-01i, ADM-07): client and admin changes

Backend branch `gdd-build`. The shipped Unity client keeps working without an update: `GET /config/client` gains one section (`popups`) and one optional query field (`platform`); the two `/lobby/popups` routes are new.

Rules: Lobby Config R18, Live Events R10, Module_Plan §7 "Lobby popups" (2026-10-22: 1 popup per session, 24 h cooldown per popup, priority, none before Session 1 onboarding ends), Onboarding R4 (no offer popup before Match 15; Battle Pass Premium excepted), ADM-07 board. Legal R8: no minor flag, so there is no minors filter.

## 1. Config key `popups` (T35)

Edited through `config/admin/popups` (editors ADMIN + LIVE_OPS; one admin acts alone, no LEAD approval). Seeded as v1 `{ "max_per_session": 1, "items": [] }`.

| Field | Rule |
|---|---|
| `max_per_session` | 0–5, default 1. Popups per app session across all popups (client rule). |
| `items[].id` | `POP-###`, unique, permanent. |
| `enabled` | Off = never served. |
| `target.kind` | `event` · `offer` · `drop` · `battle_pass` · `screen`. |
| `target.ref` | Event id, offer (`BND-`/`DSC-`), drop id or screen id. Required except for `battle_pass` (null). Not checked against live events/offers yet (those systems are not built). |
| `title` / `body` / `cta` | `{ en, ar }`, `ar` optional (null). Max 60 / 200 / 30. |
| `art` | Asset key or null. |
| `window.from` / `window.to` | ISO, server clock; `from` < `to`; must not cross a season boundary (`season_calendar`), else 400 `POPUP_WINDOW_SEASON`. |
| `priority` | 1–100, **1 = highest**; ties → earlier `window.from`, then id. |
| `audience` | `"all"` (All Captains). Segments come with ADM-27. |
| `platforms` | Non-empty subset of `android`, `ios`. |
| `min_build` | Integer or null. A client that sends no build never sees a popup with a minimum build. |
| `per_session` | 1–5, default 1. |
| `cooldown_h` | 0–720, default 24. |
| `per_day` / `per_window` | Optional extra caps per Captain (null = none). Day = Asia/Riyadh. |

LC-R2 forbidden keys (`rewards`, `rc`, `xp`, …) are rejected: popups never carry rewards.

## 2. Unity client

### 2.1 `GET /config/client?build=&lang=&platform=`

New optional `platform` (`android` | `ios`; 400 for anything else). New section `popups`: the popups live now for this platform and build, priority first, text in `lang` (English while `ar` is empty). **Not filtered per Captain** (the route is public). Use it for prefetching art only; pick the popup to show from `GET /lobby/popups`. `versions.popups` is the active version.

Schema:

```json
{
  "popups": {
    "max_per_session": "number",
    "items": [
      {
        "id": "string",
        "target": { "kind": "string", "ref": "string | null" },
        "title": "string",
        "body": "string",
        "cta": "string",
        "art": "string | null",
        "priority": "number",
        "per_session": "number",
        "cooldown_h": "number",
        "per_day": "number | null",
        "per_window": "number | null",
        "ends_at": "string"
      }
    ]
  }
}
```

Example:

```json
{
  "popups": {
    "max_per_session": 1,
    "items": [
      {
        "id": "POP-001",
        "target": { "kind": "event", "ref": "EVT-014" },
        "title": "Desert Cup",
        "body": "The weekend event is live.",
        "cta": "Open event",
        "art": null,
        "priority": 1,
        "per_session": 1,
        "cooldown_h": 24,
        "per_day": null,
        "per_window": null,
        "ends_at": "2026-12-14T21:00:00.000Z"
      }
    ]
  }
}
```

### 2.2 `GET /lobby/popups?build=&platform=&lang=` (Bearer)

The popups this Captain may see now, priority first. Server filters: enabled, inside the window, platform, minimum build, offer/drop popups only from 15 completed matches, cooldown, `per_day`, `per_window`. `lang` defaults to the session language. Same item shape as 2.1.

```json
{ "data": { "max_per_session": "number", "items": ["<item as in 2.1>"] } }
```

```json
{ "data": { "max_per_session": 1, "items": [] } }
```

### 2.3 `POST /lobby/popups/:id/shown` (Bearer)

Call once when the popup is drawn. Body `{ "impression_id": "<uuid v4, new per impression>" }` (unknown fields → 400; `:id` must be `POP-###`). Starts the cooldown and counts the day/window caps. A retry with the same `impression_id` returns the same result with `replay: true` and is not counted again.

```json
{ "data": { "id": "string", "shown_at": "string", "cooldown_ends_at": "string", "replay": "boolean" } }
```

```json
{ "data": { "id": "POP-001", "shown_at": "2026-12-10T12:00:00.000Z", "cooldown_ends_at": "2026-12-11T12:00:00.000Z", "replay": false } }
```

Errors: 404 `POPUP_NOT_FOUND`; 409 `POPUP_NOT_ELIGIBLE` with `reason` `not_live` | `matches` | `cooldown` | `per_day` | `per_window` (do not show it; no toast).

### 2.4 Client rules (the server has no app-session boundary)

- At most `max_per_session` popups per app session, and each popup at most its `per_session`.
- None while the Session 1 onboarding flow runs (M06 owns that flag).
- Show on a Lobby visit only, never mid-match. Closing returns to the Lobby; the CTA opens `target`.

### Unity checklist

- [ ] Send `platform` (and `build`) on `GET /config/client` and `GET /lobby/popups`.
- [ ] On Lobby show (not during Session 1 onboarding, session cap not reached): `GET /lobby/popups`, show `items[0]`.
- [ ] `POST /lobby/popups/:id/shown` with a new UUID when it is drawn; ignore 409.
- [ ] Close → Lobby; CTA → the target screen.

## 3. Admin (ADM-07)

Through T35 only: `GET config/admin/popups`, `POST config/admin/popups/validate | drafts`, `POST config/admin/popups/versions/:v/activate`, `POST config/admin/popups/rollback`. Every change is audited. Arabic fields optional with "Convert from English".

## 4. Database

- New collection `lobby_popup_states`, unique `{ userId, popupId }` (migration `20261022104921-lobbyPopupStateIndexes`, idempotent). One row per Captain per popup: `lastShownAt`, `lastImpressionId`, `dayKey`/`dayCount`, `windowFrom`/`windowCount`.
- The `popups` key needs no migration (seeded on start).
