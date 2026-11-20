# M24 Live Events (LIV-01…05, PRG-12e): client changes

Backend branch `Update-Back-as-per-GDD` (commits `0f792b9`; Event Set purchase through the M17 store in `2cdde34`). Additive only: four new routes under `/live-events` (plus one dev-only route) and one new optional block `progress.event_missions` in the match result. No field removed or renamed. The shipped client keeps working; it just shows no events.

Rules: Live Events (Event Types, Rules #1, #3), Lobby Config #11, Daily Reward R6 / H-#15 (no LXP stacking), Discount Engine #11, #17–23, Mission Machine task rules (SR1–SR6), UI 2 LIV-01…05.

## 1. What a live event is

Live Ops schedules events in config key `live_events` (editors LIVE_OPS; Event Set prices need LEAD approval). Each event uses one of 4 templates:

| `template` | What it has | Screens |
|---|---|---|
| `cultural` | 7-day login calendar (`calendar`) | LIV-01, LIV-02 |
| `lxp_boost` | 2× LXP on every match while live (LXP only) | LIV-04 banner |
| `store_offer` | Event Set (`set`): 2–6 items for RG at 15–35 % off | LIV-05 |
| `event_missions` | 1–10 missions (`missions`) that pay BPXP and/or an item | PRG-12e |

- An event never crosses a ranked season reset (Live Events #1); such an event is not shown.
- At most 1 cultural and 1 boost event are live at once.
- Event Sets are switched off at launch. They need **two** Live Ops switches: `live_events.event_sets_enabled` and the M17 bundle switch `store.bundles_enabled` (both default `false`). Until both are on, the server lists no `store_offer` event and `set` is `null`. The client can also read the bundle switch from `GET /config/client` → `data.store.bundles_enabled` (see `docs/m17-store-client-changes.md`) and hide Event Set entry points while it is false.
- Every time is server time. Use `server_now` for countdowns, never the device clock. Calendar days are **Riyadh days** (UTC+3).
- `name` and mission `text` are English only for now (Arabic comes in Phase 2). Names may still read `[N]` until the events are named.

All routes need the Bearer token. Responses are **not** wrapped in `{ data }`. Event ids are `[a-z0-9_-]{1,40}`; anything else → 400 `bad_event_id`.

## 2. Shared shapes

Item (art by `asset_type` + `asset_id`):

```json
{ "code": "string", "name": "string", "rarity": "string | null", "asset_type": "string | null", "asset_id": "number | null" }
```

Event summary:

```json
{
  "id": "string",
  "template": "cultural | lxp_boost | store_offer | event_missions",
  "name": "string",
  "theme": "string",
  "phase": "live | upcoming",
  "starts_at": "string",
  "ends_at": "string",
  "calendar_claimable": "boolean",
  "missions_done": "number",
  "missions_total": "number"
}
```

- `theme`: art / colour key for the board (e.g. `ramadan`, `national_day`, `eid`).
- `calendar_claimable`: a login day can be claimed now (Lobby Events dot).

## 3. `GET /live-events` (LIV-01 Events tab, LIV-04 banner)

Live and upcoming events, plus the LXP Boost banner.

```json
{
  "server_now": "string",
  "events": ["<event summary>"],
  "lxp_boost": { "live": "boolean", "multiplier": "number | null", "ends_at": "string | null" }
}
```

```json
{
  "server_now": "2027-02-18T09:00:00.000Z",
  "events": [
    {
      "id": "ramadan_2027",
      "template": "cultural",
      "name": "Ramadan Nights",
      "theme": "ramadan",
      "phase": "live",
      "starts_at": "2027-02-17T21:00:00.000Z",
      "ends_at": "2027-02-24T21:00:00.000Z",
      "calendar_claimable": true,
      "missions_done": 0,
      "missions_total": 0
    }
  ],
  "lxp_boost": { "live": false, "multiplier": null, "ends_at": null }
}
```

`lxp_boost.multiplier` is 2 while a boost weekend is live. During it, the match result's `lxp.multiplier` already shows the boost the server used: the higher of the weekend (2×) and the Captain's Daily Reward boost, never both multiplied.

## 4. `GET /live-events/:id` (LIV-02 / LIV-05 / PRG-12e)

The summary plus the event's blocks. Blocks the template doesn't use are `null` (`calendar`, `set`) or `[]` (`missions`).

```json
{
  "id": "string", "template": "string", "name": "string", "theme": "string", "phase": "string",
  "starts_at": "string", "ends_at": "string", "calendar_claimable": "boolean",
  "missions_done": "number", "missions_total": "number",
  "server_now": "string",
  "calendar": {
    "ready": "boolean",
    "claimable_day": "number | null",
    "today": "number",
    "next_day_at": "string",
    "days": [{ "day": "number", "rc": "number", "item": "<item> | null", "state": "string" }]
  },
  "missions": [{
    "id": "string", "task": "string", "mode": "string", "target": "number", "count": "number",
    "text": "string", "bpxp": "number", "item": "<item> | null", "completed": "boolean"
  }],
  "set": {
    "bundle_id": "string",
    "items": [{ "code": "string", "name": "string", "rarity": "string | null", "asset_type": "string | null",
                "asset_id": "number | null", "owned": "boolean", "list_rg": "number" }],
    "price": {
      "hidden": "boolean", "kind": "full | complete", "depth_pct": "number", "was_rg": "number", "price_rg": "number",
      "shares": [{ "code": "string", "share_rg": "number", "owned": "boolean" }]
    },
    "bought": "boolean",
    "partly_owned": "boolean",
    "account_linked": "boolean",
    "rg_balance": "number"
  }
}
```

Unknown id, an ended event or a switched-off one → 404 `event_not_found`.

### 4.1 `calendar` (cultural only)

- `today`: the event's own day (Day 1 = the Riyadh day it starts). 0 or less before the start, above 7 after the calendar.
- `ready: false`: an item day isn't authored yet; nothing can be claimed until it is.
- `next_day_at`: the next Riyadh midnight ("next reward in").
- `days[].rc`: RC on the RC days (Day 1 = 100, Day 4 = 150), 0 on item days. Days 2, 3, 5, 6 and 7 pay an item (`days[].item`); Day 7 is always a Rare cosmetic.
- `days[].state`:

| `state` | Meaning |
|---|---|
| `claimable` | Today's day, not claimed yet (LIV-02b). |
| `claimed_today` | Claimed today (LIV-02c). |
| `claimed` | Claimed on its own day earlier. |
| `tomorrow` | Opens at `next_day_at` (shown after today's claim). |
| `missed` | Its day passed unclaimed: **gone**; a missed day can't be claimed later. |
| `locked` | Later day, or the calendar is not open. |

### 4.2 `missions` (event_missions only)

- Progress comes from match results only (same task rules as season missions: SR1 time in seconds, shown as mm:ss). `count` never goes above `target`.
- `mode`: `any`, `drift_duel`, `elimination`, `drift_club` or `training`. SR5 / SR6 never count in Training.
- A completed mission pays its `bpxp` to the active Battle Pass and its `item` once. No claim step. With no pass active that month, the BPXP is not paid.

### 4.3 `set` (store_offer only)

- `price.price_rg`: what the Captain pays now, rounded down to 10 RG. `was_rg`: the struck-through list total of the items still to buy.
- `price.kind`: `full` = LIV-05a "Event Set"; `complete` = LIV-05b "Complete the set" (owned items are taken off at their share of the bundle price).
- `price.hidden: true` (all items, or all but one, owned): hide the set.
- `bought: true`: already bought (one buy per event); hide the Buy button.
- `partly_owned: true`: the Captain owns some of the items (and the set is not hidden). **Show the set with the Buy button disabled.** A partly owned set is not sold for now: the "Complete the set" price (LIV-05b) is still an open design item. In practice `partly_owned` is true whenever `price.kind` is `complete` and `price.hidden` is false.
- `account_linked: false` → LIV-05d link flow. `rg_balance` < `price_rg` → LIV-05e short-on-RG state (display only; the server re-checks).
- `set` is `null` if a set item has no RG price (Live Ops config error), or while either Event Set switch is off (§1).

## 5. `POST /live-events/:id/calendar/claim` (LIV-02)

No body. Claims today's day.

```json
{ "claimed": "boolean", "day": "number | null", "rc": "number", "item": "<item> | null", "event": "<detail as in §4>" }
```

```json
{
  "claimed": true,
  "day": 1,
  "rc": 100,
  "item": null,
  "event": { "id": "ramadan_2027", "...": "same as GET /live-events/:id" }
}
```

- `rc`: RC actually credited (after the server's RC rules), which can differ from `days[].rc`.
- Nothing to claim (already claimed today, past Day 7) → 200 with `claimed: false`, `day: null`, `rc: 0`, `item: null`. Not an error; just refresh from `event`.

Errors (body `{ "code": "...", "message": "..." }`):

| Status | `code` | Client action |
|---|---|---|
| 400 | `no_calendar` | Not a cultural event: don't show the calendar. |
| 409 | `event_not_live` | Not started yet: show the countdown. |
| 409 | `calendar_not_ready` | Rewards not authored yet: keep the button disabled. |
| 404 | `event_not_found` | Refresh `GET /live-events`. |

## 6. `POST /live-events/:id/set/buy` (LIV-05)

```json
{ "idempotencyKey": "string" }
```

```json
{ "idempotencyKey": "6f1c2a8e-3b7d-4e2a-9c1f-0a5d7e9b4c21" }
```

- `idempotencyKey`: 8–80 characters `[A-Za-z0-9:_-]`. A new key per Buy tap; reuse it only to retry the same tap. Unknown fields → 400.
- The price is the server's; the client never sends it.
- **Response 200:** the event detail (§4) with `set.bought: true`.

The buy goes through the M17 store purchase pipeline: one RG debit, every missing item into the inventory and the set recorded, all at once. If anything fails, nothing is charged or granted. RG only, never RC; store deals never apply (the set price already carries its discount).

**Retrying:** send the same `idempotencyKey` again after a timeout or lost response. If the first buy went through, the answer is the same 200 and nothing is charged twice.

| Status | `code` | Client action |
|---|---|---|
| 404 | `event_not_found` | Refresh `GET /live-events` (also when Event Sets were switched off). |
| 403 | `BUNDLES_PAUSED` | Bundles were paused: hide the Event Set and refresh `GET /config/client`. |
| 409 | `set_unavailable` | Not on sale any more, already bought, or (almost) all items owned: refresh the event. |
| 409 | `set_partly_owned` | Some items are owned: refresh; show the set disabled (§4.3). |
| 403 | `guest_must_link` | LIV-05d: link the account first. |
| 400 | `insufficient_rg` | LIV-05e: route to the RG store. |
| 409 | `ALREADY_OWNED` | An item arrived from elsewhere meanwhile: refresh the event. |
| 409 | `PURCHASE_PENDING` | The same key is still being processed: retry with the same key shortly. |
| 409 | `PURCHASE_REFUNDED` | That buy failed and the RG was given back: refresh, then buy again with a new key. |
| 409 | `IDEMPOTENCY_KEY_REUSED` | The key was used for another purchase: buy again with a new key. |

## 7. Match result: `progress.event_missions`

`GET /matches/:id/result` and socket `match:result` (see `docs/g06-post-match-client-changes.md`) gain an optional `progress.event_missions`: the event missions this match moved. It is missing on older results and `[]` when none moved.

```json
{
  "progress": {
    "event_missions": [{
      "event_id": "string", "mission_id": "string", "task": "string", "text": "string",
      "before": "number", "after": "number", "target": "number", "completed": "boolean",
      "bpxp": "number | null", "item": "string | null"
    }],
    "bpxp": "number | null"
  }
}
```

```json
{
  "progress": {
    "event_missions": [{
      "event_id": "nd_2027_missions", "mission_id": "m1", "task": "SR2", "text": "Win 3 Drift Duels",
      "before": 2, "after": 3, "target": 3, "completed": true, "bpxp": 200, "item": "STK-041"
    }],
    "bpxp": 350
  }
}
```

- `item`: the item code paid on completion (null if none or not completed).
- `bpxp`: BPXP this mission put on the active Battle Pass; null when not completed or no pass is active.
- `progress.bpxp` is now the sum of `missions[].bpxp` **and** `event_missions[].bpxp`. Keep showing the Pass step only when it's not null.

## 8. Dev only

- `POST /live-events/:id/set/dev-grant`: gives the set without RG when `LIVE_EVENTS_DEV_GRANT=true` and not production (404 otherwise). For QA and Play Mode only.
- `LIVE_EVENTS_DEV_NOW` (ISO date, not production) moves the live-events clock for testing.

## Unity checklist

- [ ] Events tab (LIV-01) from `GET /live-events`; Lobby Events dot when any `calendar_claimable` is true.
- [ ] LIV-04 banner when `lxp_boost.live`; countdown to `ends_at` from `server_now`.
- [ ] Event board from `GET /live-events/:id`, branching on `template`; map `theme` to board art.
- [ ] LIV-02 calendar: 7 tiles by `days[].state`; claim with `POST …/calendar/claim`; treat `claimed: false` as a refresh, not an error; "next reward in" from `next_day_at`.
- [ ] Event missions (PRG-12e): rows from `missions` (`count` / `target`, SR1 as mm:ss, `bpxp` chip, item art).
- [ ] Post-match: rows from `progress.event_missions` in the Missions step; Pass step still keyed on `progress.bpxp`.
- [ ] LIV-05 Event Set: `price.kind` full / complete, struck `was_rg`, hide when `price.hidden` or `bought`; guest → LIV-05d; short on RG → LIV-05e.
- [ ] `set.partly_owned: true` → show the set with Buy disabled (no "Complete the set" sale yet).
- [ ] Hide Event Set entry points while `GET /config/client` → `data.store.bundles_enabled` is false; 403 `BUNDLES_PAUSED` on buy → hide it and refresh the client config.
- [ ] Buy sends a new `idempotencyKey` per tap; on a timeout retry with the **same** key; handle the §6 error table (`set_partly_owned`, `ALREADY_OWNED`, `PURCHASE_PENDING`, `PURCHASE_REFUNDED`, `IDEMPOTENCY_KEY_REUSED`).
- [ ] Remove any "coming soon" / 503 `purchase_unavailable` handling: the Event Set purchase is live.
- [ ] All countdowns from `server_now`; never the device clock.
