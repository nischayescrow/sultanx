# G06 Post-match — client changes

Backend branch `gdd-build`. Rules: GDD Level Rewards R1/R8/R9, Achievements R1–R3/R6, Rank Rewards R1–R3, Mission Machine R1/R5/R6, UI registry PST-05/06/07/09/19/22 ("a step shows only if its system changed", UIX-353). Builds on G01 (`backend/docs/g01-match-core-client-changes.md`).

**Additive only.** `GET /matches/:id/result` and socket `match:result` keep every G01 field. New: a `progress` block (what this match changed) and `rank` / `bot` / `level` on each standings row. The legacy `PATCH /match-player-data/update` is unchanged; the G06 client stops calling it for server-settled matches (Duel, Elimination, Training), so each match is settled once.

## 1. `progress` (null until paid; held / voided / unranked rooms = null)

```json
{
  "progress": {
    "level": {
      "before": { "level": "number", "xp": "number", "need": "number", "total_xp": "number", "is_max": "boolean" },
      "after": { "level": "number", "xp": "number", "need": "number", "total_xp": "number", "is_max": "boolean" },
      "ups": [ { "level": "number", "rc": "number|null", "item_code": "string|null", "category": "string|null", "rarity": "string|null" } ]
    },
    "achievements": [ { "id": "string", "task_key": "string", "before": "number", "after": "number",
                        "thresholds": ["number"], "titles": ["string"], "tier_before": "number", "tier_after": "number",
                        "grants": [ { "tier": "number", "tier_name": "string", "title_id": "string", "rc": "number|null" } ] } ],
    "missions": [ { "mission_id": "number", "cadence": "string", "task": "string", "text": "string", "before": "number", "after": "number",
                    "target": "number", "completed": "boolean",
                    "reward": { "name": "string", "quantity": "number", "asset_type": "string" },
                    "bpxp": "number|null" } ],
    "rank_reward": { "rank": "string", "rc": "number|null", "item_code": "string|null" },
    "bpxp": "number|null"
  }
}
```

```json
{
  "progress": {
    "level": {
      "before": { "level": 27, "xp": 2650, "need": 2700, "total_xp": 37750, "is_max": false },
      "after": { "level": 28, "xp": 43, "need": 2800, "total_xp": 37843, "is_max": false },
      "ups": [ { "level": 28, "rc": 50, "item_code": "TTL-TBD-L28", "category": "Player Title", "rarity": "Rare" } ]
    },
    "achievements": [ { "id": "ACH-001", "task_key": "win_duels", "before": 9, "after": 10,
                        "thresholds": [1, 10, 50, 200, 500], "titles": ["TTL-014", "TTL-015", "TTL-016", "TTL-017", "TTL-018"],
                        "tier_before": 1, "tier_after": 2,
                        "grants": [ { "tier": 2, "tier_name": "Silver", "title_id": "TTL-015", "rc": 100 } ] } ],
    "missions": [ { "mission_id": 12, "cadence": "weekly", "task": "SR3", "text": "1,000 drift points in one Drift Duel drift", "before": 840,
                    "after": 1000, "target": 1000, "completed": true,
                    "reward": { "name": "Royal Coin", "quantity": 50, "asset_type": "coin" },
                    "bpxp": 150 } ],
    "rank_reward": null,
    "bpxp": 150
  }
}
```

- `level`: the Captain Level bar before the LXP grant and after it (`xp` / `need` inside the level, 100 × level; `need` 0 and `is_max` at L50). Null (rest of the block still filled) if the server could not read the bar; the client skips the Level step. `ups` = every level reached by this match with its payout (M08: +`economy.level_up_rc` RC × Prosperity, the level item; `item_code` may be a `<PREFIX>-TBD-L<NN>` placeholder until the catalog has it).
- `achievements`: only counters this match moved (Auto Rooms, Drift Duel / Elimination; Drift Club with G04). `tier_*` = tiers reached (0 = none, 1 Bronze … 5 Royal). `grants` = tiers first reached now: title + RC (`economy.ach_tier_rc`).
- `missions`: only missions whose progress changed. `completed` = target reached by this match; `reward` = what it paid (auto-claimed). `bpxp` = BPXP this mission put on the active Battle Pass when it was auto-claimed; null when the mission is not completed, no pass is active, or the pass board has no row for it (M23).
- `rank_reward`: what this match's full-rank promotion paid (`economy.rank_promotion_rc`, once per player, season and rank; `item_code` only when this match paid the first-ever rank-up item). Each part is null when an earlier match already paid it, and the whole field is null when this match paid nothing (for example a re-climb to the same rank after a demotion in one season). Sub-tier changes are in `rxp.promoted` (no reward).
- `bpxp`: total BPXP this match put on the active Battle Pass = the sum of `missions[].bpxp` (missions are the only BPXP source, M23). Null when it is 0 (no pass active, no mission completed); the client skips the Pass step (PST-10, UIX-353). No pass is active before Season 1 (Dec 2026), so it is null until then.
- A settle retry keeps the block as first written.

## 2. `rxp.before` / `rxp.after`: `need`

New `need` = RXP of the current sub-tier from the rank config (the Rank step bar: `rank_xp / need`); null if unknown.

## 3. `standings[]`

New per row: `rank` (rank at the match start; a bot carries the Captain's rank), `bot`, and `level` (Captain Level before this match's LXP, the same for every player's result; null when unknown).

## Unity checklist

- [ ] Build the post-match steps from `MatchResult` only (Result → Income → Level → Achievements → Rank → Missions; Pass when `bpxp` is not null); skip a step whose block is empty.
- [ ] Level step: bar from `progress.level.before` → `after`; level-up screen per `ups[]` (RC + item).
- [ ] Achievements step: rows from `progress.achievements`; tier-up screen per `grants[]`.
- [ ] Rank step: `rxp` (+ the reward screen only when `rank_reward` is not null).
- [ ] Missions step: `progress.missions` (show the `bpxp` chip on a row when it is not null).
- [ ] Pass step (PST-10): only when `progress.bpxp` is not null; add `progress.bpxp` to the pass bar, then refresh the pass from `GET /battle-pass/state` for the new tier.
- [ ] Legacy settle: read `bpxp` (`number|null`) on each `missionPopUp[]` item.
- [ ] Stop the legacy `PATCH /match-player-data/update` (GameModeExp) for server-settled matches.

### Change (2026-10-31): `missions[].cadence`

`daily` | `weekly` (the mission's type). PST-09 shows it in the mission tag pill (DAILY / WEEKLY); the gold line carries the mission id and its task category.

### Change (2026-11-17): Battle Pass BPXP (M23, PST-10)

Additive. `progress.bpxp` is now filled (sum of the match's mission BPXP, null when 0), each `progress.missions[]` row has `bpxp` (`number|null`), and each legacy `missionPopUp[]` item from `PATCH /match-player-data/update` has `bpxp` (`number|null`). Show the Pass step only when `progress.bpxp` is not null; read the pass tier from `GET /battle-pass/state`, not from this block. A settle retry keeps the first-written values.
