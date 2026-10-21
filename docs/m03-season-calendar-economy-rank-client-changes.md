# M03 Season calendar, economy config and rank config: client changes

Backend branch `gdd-build`. The shipped Unity client keeps working without an update: the new `/config/client` keys are additive, and no request changes.

Rules (Module_Plan M03, Delta B5/B8/B10/B13, Rank_Algorithm GDD of 2026-10-21):

- **Seasons come from config** (`season_calendar`). Season 1 (soft launch) is **December 2026, 1 month, 1 Battle Pass**. The Ramadan season is **January–February 2027, 2 months, 2 passes**. Every boundary is 00:00 Asia/Riyadh. After the last listed season the server repeats the last season's length until more seasons are added.
- **Economy amounts are config** (`economy`): level-up RC 50 (used from M08), Base pay 10 RC per completed Drift Duel / Elimination match (used from G01), daily RC alert 360. The client only displays them; the server grants.
- **New rank ladder.** RXP per sub-tier: Salik 200 · Saqr 3×500 · Fursan 3×750 · Ameer 3×1,000 · Malik 3×2,000 · Sultan X 5,000. Entry RXP: Saqr I 200 · Fursan I 1,700 · Ameer I 3,950 · Malik I 6,950 · Sultan X 12,950. A Drift Duel loss to a higher full rank is ×0.8. Existing players keep their total RXP and move to the matching rank on the new ladder.
- **New rank movement (Rank_Algorithm #17–18).** A gain that reaches the bar moves to the next sub-tier (or rank) at **0 RXP**; the excess is not carried, so one match promotes at most one step. A loss drops sub-tiers inside the rank with the overflow carried (Saqr II 50, −80 → Saqr I 470) but **never below the current rank's sub-tier I at 0**. No demotion between ranks and no demotion shield: `demotionShieldActive` is always `false` now (the key stays).

## 1. `GET /config/client`: two new keys

| Key | Type | Meaning |
|---|---|---|
| `seasons.current_season_id` | number | Season now (`0` before Season 1). Equals the `seasonId` used by rank data. |
| `seasons.list[]` | array | Every configured season, in order. |
| `seasons.list[].id` | number | Season number (1, 2, …). |
| `seasons.list[].start` | string | First month, `YYYY-MM` (Asia/Riyadh). |
| `seasons.list[].months` | number | Length in calendar months. |
| `seasons.list[].passes` | number | Monthly Battle Passes in the season. |
| `seasons.list[].starts_at` / `ends_at` | string | `[start, end)` as UTC ISO instants. Use these for countdowns; don't compute boundaries on the device. |
| `economy.level_up_rc` | number | RC per Player Level up. |
| `economy.base_pay_rc` | number | Base pay RC per completed Duel / Elimination match. |
| `economy.rc_daily_alert` | number | Server analytics threshold. Not shown to players. |

`versions` also lists `season_calendar` and `economy`. The ETag changes when either key changes.

Schema (new keys only):

```json
{
  "data": {
    "versions": { "season_calendar": "number", "economy": "number" },
    "seasons": {
      "current_season_id": "number",
      "list": [
        {
          "id": "number",
          "start": "string",
          "months": "number",
          "passes": "number",
          "starts_at": "string",
          "ends_at": "string"
        }
      ]
    },
    "economy": {
      "level_up_rc": "number",
      "base_pay_rc": "number",
      "rc_daily_alert": "number"
    }
  }
}
```

Example (on 2026-12-15):

```json
{
  "data": {
    "versions": { "season_calendar": 2, "economy": 1 },
    "seasons": {
      "current_season_id": 1,
      "list": [
        {
          "id": 1,
          "start": "2026-12",
          "months": 1,
          "passes": 1,
          "starts_at": "2026-11-30T21:00:00.000Z",
          "ends_at": "2026-12-31T21:00:00.000Z"
        },
        {
          "id": 2,
          "start": "2027-01",
          "months": 2,
          "passes": 2,
          "starts_at": "2026-12-31T21:00:00.000Z",
          "ends_at": "2027-02-28T21:00:00.000Z"
        }
      ]
    },
    "economy": { "level_up_rc": 50, "base_pay_rc": 10, "rc_daily_alert": 360 }
  }
}
```

## 2. Rank data (no new keys)

- The rank routes are unchanged. The rank ladder in the rank state response (`ranks[].xpPerSubTier`, `cumulativeXpRequired`) now shows the new numbers. **Read thresholds from that response; never hard-code them.**
- After the migration runs, a player's `rank`, `subTier` and `rankXp` can change once (re-tiered on the new ladder; total RXP is kept). Re-read the rank state on lobby return.
- The full rank reset still happens at the Season 1 start.

## 3. Server-only changes (no client work)

- B5: the server keeps each player's RC earned per Riyadh day and logs the `rc_daily_alert` analytics event when it passes `economy.rc_daily_alert` (fires at 361 with the default).
- B10: comment cleanup only. `peakRankThisSeason` stays (the soft reset reads it); there is no peak-rank badge.
- `rank.streak_scope` is now `session` in config.

## Unity checklist

- [ ] `SxAppConfig`: parse `seasons` (`current_season_id`, `list[]` with `id`, `start`, `months`, `passes`, `starts_at`, `ends_at`) and `economy`; missing keys (older server) parse as empty / defaults.
- [ ] EditMode test on the parse (category `SultanX.Core`).
- [ ] M09 (U13): fill the season dropdown from `seasons.list`, not the prefab.
- [ ] M14: list any client code that shows rank thresholds; take them from the rank state response.
- [ ] Never send RC/XP totals; `economy` values are display-only.
