# MF4 Daily Reward independent weeks (LOB-03, ADM-44): client and admin changes

Backend branch `gdd-build`. Replaces M04's 8-week loop (`70cfd2b`).

Rules (GDD syncs 2026-10-23 and 2026-10-24): Daily_Reward R2–R5, R12 (independent Mon–Sun weeks: no cycle, no loop, no Battle Pass or season alignment; a Day 7 exclusive is never given again), R13 (one reward per day: one RC amount, one boost, one item or one rental; no ×N packs, no combined rewards), R14 (Day 3: Common/Uncommon cosmetic), R15 (Day 5: free rental of the week's Thursday drop car, any rarity, duration per week, default 30 min), sheet **Weekly Items** (Launch weeks 1–8, used once, in order; the "Reserve" column is for later Day 3s); Car Trial & Rental R12.

## 1. Config keys (T35)

### `daily_reward` (editors ADMIN + DESIGN), changed

Fixed days only: `{ days: { day1, day2, day4, day6 }, legacy_bumper }`. Defaults: Day 1 150 RC · Day 2 2× LXP 2 h · Day 4 200 RC · Day 6 2× LXP 4 h (350 RC a week). Each fixed day is RC **or** a boost (400 `CONFIG_INVALID` for both or neither). `rotation_anchor` and `rotation` are removed (strict schema). Until the MF4 migration runs, the stored M04 version (Day 6 = 200 RC + boost) fails the new schema and the server serves the defaults above (it logs `CONFIG_PAYLOAD_INVALID`).

### `daily_reward_weeks` (editors ADMIN + LIVE_OPS, no approval), new

| Field | Rule |
|---|---|
| `launch_start` | Monday `YYYY-MM-DD` of Launch week 1, or null (no Launch weeks yet). |
| `launch_weeks[]` | `{ week, day3, day5, day7 }`, weeks 1..n in order (max 52). Seeded from the Weekly Items sheet. Used once from `launch_start`; week n+1 does **not** go back to week 1. |
| `weeks[]` | `{ iso_week: "YYYY-Www", day3, day5, day7 }`, one entry per ISO week (max 520), not inside the Launch weeks. |
| `day3`, `day7` | `{ item_id: PREFIX-###, name: { en, ar \| null }, asset_ref: { asset_type, asset_id } \| null }`. |
| `day5` | `{ car_id: "CAR-###" \| null, minutes: 1–10080 }`; seed `{ car_id: null, minutes: 30 }` (drop cars are not in the GDD yet). `car_id` null = Day 5 has no reward that week. |

- **No fallback:** a week with no Launch week and no `weeks` entry gives the fixed days only (Days 3/5/7 LOCKED, empty).
- **Day 7 exclusive once:** a Day 7 `item_id` may appear only once in the whole key (any day, any week), else 400 `CONFIG_INVALID`. Rarity (Rare max / Epic in cultural weeks; Day 3 Common/Uncommon) is not checked: there is no PREFIX catalog with rarity yet (M15).
- **Started weeks are frozen:** a draft, activation or rollback that adds, changes or removes the items of the current or a past week is 400 `DAILY_WEEK_STARTED` (`issues[].path` = `weeks.<iso>`, `launch_weeks.<i>` or `launch_start`). `launch_start` must be a Monday after the current week and is frozen once Launch week 1 has started.

## 2. Unity client

### 2.1 `GET /reward/calendar`

The current Mon–Sun week only. **`?week=` is gone** (ignored: always the current week). Removed: `rotation_week`, `selected_week`, `weeks_available`, `preview`. Added: `week_start`, `iso_week`, `has_weekly_items`, and `days[].rental`.

Schema:

```json
{
  "data": {
    "server_time": "string",
    "today_key": "string",
    "today": "number",
    "reset_at": "string",
    "week_start": "string",
    "iso_week": "string",
    "has_weekly_items": "boolean",
    "first_claim_done": "boolean",
    "active_lxp_boost": "object | null",
    "days": [
      {
        "day": "number",
        "day_key": "string",
        "state": "string",
        "rc": "number | null",
        "lxp_boost": { "multiplier": "number", "duration_s": "number" },
        "item": { "item_id": "string", "name": "string", "exclusive": "boolean", "asset_type": "string | null", "asset_id": "number | null" },
        "rental": { "car_id": "string", "minutes": "number" },
        "claim_id": "string | null"
      }
    ]
  }
}
```

Example (Friday of a week with a drop car):

```json
{
  "data": {
    "server_time": "2026-10-23T09:00:00.000Z",
    "today_key": "2026-10-23",
    "today": 5,
    "reset_at": "2026-10-23T21:00:00.000Z",
    "week_start": "2026-10-19",
    "iso_week": "2026-W43",
    "has_weekly_items": true,
    "first_claim_done": true,
    "active_lxp_boost": null,
    "days": [
      { "day": 5, "day_key": "2026-10-23", "state": "AVAILABLE", "rc": null, "lxp_boost": null, "item": null,
        "rental": { "car_id": "CAR-031", "minutes": 30 }, "claim_id": null }
    ]
  }
}
```

`day_key` is never null. Days 3/5/7 with nothing set have `item: null`, `rental: null` and state `LOCKED` (or `CLAIMED`). Day 6 is now `rc: null` + the boost.

### 2.2 `POST /reward/claim`

`rotation_week` → `iso_week`. New `rental` on a Day 5 claim:

```json
{ "rental": { "car_id": "CAR-031", "minutes": 30, "use_by": "2026-10-25T21:00:00.000Z", "status": "pending_rental_system" } }
```

`status` stays `pending_rental_system` until the rental system (M17) provides `DAILY_RENTAL_GRANTER` (see `src/modules/daily-reward/daily-rental.hook.ts`); then `granted`. The claim is recorded once per player per week (key `daily_rental:<userId>:<isoWeek>`). `use_by` = the Monday reset; the timer starts on first drive (rental system). `item.status` `already_owned` means the player already earned the item (a Day 7 exclusive is never granted twice: unique key `daily_exclusive:<userId>:<itemId>`). EV-011 `reward_type` gains `rental`.

### 2.3 Unity checklist

- [ ] `DailyRewardService`: no `week` query / `WrapWeek` / `StepWeek`; read `week_start`, `iso_week`, `has_weekly_items`, `days[].rental`, claim `rental`.
- [ ] LOB-03: no week stepper or PREVIEW badge; Friday = CAR RENTAL card ("Drop car rental", "Free · N min"); Saturday = LXP BOOST only.
- [ ] Claim view: `iso_week` instead of `rotation_week`; a pending rental shows "Earned · arrives soon".

## 3. Admin (ADM-44)

- Edit `daily_reward_weeks` through `config/admin/daily_reward_weeks` (LIVE_OPS): Day 3 item, Day 5 drop car + minutes, Day 7 item; `daily_reward` (DESIGN) as before.
- `GET /reward/admin/weeks?count=1..52` (default 12; ADMIN, LIVE_OPS, DESIGN, LEAD; not audited): the weeks from the current one with `iso_week`, `week_start`, `current`, `source` (`launch` | `live_ops` | `none`), `launch_week`, `day3`/`day7` (`{ item_id, name }` or null), `day5` (`{ car_id, minutes }` or null) and `warning` ("No items: fixed days only", or "No drop car: Day 5 has no reward").

## 4. Migration

`20261023125605-mf4DailyRewardWeeks`: new `daily_reward` version with the 2026-10-24 fixed days and no loop fields; `daily_reward_weeks` v1 = the Weekly Items sheet (Day 3/Day 7, Day 5 rental with no car, 30 min) with `launch_start` = the old anchor (skipped when the API already seeded the key; same content); claims `rotationWeek` → `launchWeek` + `isoWeek`; unique partial index `item.grantKey_1_unique`. Restart the API afterwards.
