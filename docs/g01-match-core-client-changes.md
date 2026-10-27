# G01 Match core (server settlement, Base pay, bots, Elimination cuts, Training LXP) — client changes

Backend branch `gdd-build`. Rules: GDD Drift Duel Scoring R1–R14 + Examples, Elimination Scoring R1–R21 + Positions/Examples, Training Mode R8–R12 + Validation, Rank Algorithm R1–R31 + Formulas #1–22, Game Modes Structure R30/R36 (bots), Mission Machine R1/R5/R6, Achievements R2/R3/R6, Currency System (Base pay 10 RC, GDD 2026-10-21), Rank Rewards R1/R3. P1 plan T16–T24, T29–T31 (the T13–T15 ticket / telemetry / anti-cheat routes are unchanged).

**The client never sends a result.** Every number below comes from telemetry the server re-scores. `client_summary` on `/finish` and `hud.points_total` on batches are divergence checks only.

## 1. Settlement (T22)

When a match ends (every player finished/left, or the deadline at end + 60 s), the server settles it (BullMQ `match-settle`, plus a 1-min recovery sweep):

1. anti-cheat validation (T15) → canonical score per slot; bots score their server trace (§4);
2. outcome:
   - **Drift Duel:** higher score wins; draw when |a − b| ≤ 0.5 % of the higher (R3); a quitter/disconnecter loses and the other wins (R12/R14); a voided player scores 0 (RA #29);
   - **Elimination:** server cuts per window (§3); a quitter/disconnecter takes the lowest open position (R21); an eliminated Captain who Exits **completes** the match;
3. EXP (DP-01…EB-01, SV-01 × position multiplier) → **RC = floor(EXP ÷ 5) + 10 Base pay** per completed Drift Duel/Elimination match (none on quit/disconnect, Training, Drift Club, Custom Rooms) → ledger, × Prosperity Index; **LXP = EXP** → ledger (× an active LXP boost);
4. RXP (ranked only) → rank engine (floor, no carry); full-rank promotion → `economy.rank_promotion_rc` (200) RC + first-ever rank-up item;
5. fan-out (each once): missions (SR1 from match start → end/eliminated_at; SR5 Elimination = top 2; SR6 Drift Duel only; a draw keeps SR6), achievements (Auto Rooms; ACH-001…004 → tier title + 100 RC), level-ups (+50 RC + item, from the LXP grant), Recent Players, profile/history rows, EV-002 `match_end`, socket `match:result`.

Per participant: `settling → settled | held | voided`. **Held** (anti-cheat HOLD) and **voided** pay nothing; `held` waits for review (T36, admin). Ledger keys `m:{matchId}:{userId}:{RC|LXP}`: a retry never pays twice.

Session win streak (MO-02 / RA ST): consecutive wins (Elimination: 1st places) in the same **play session** and mode; a draw keeps it, a loss/quit/disconnect resets it. EB-01: first completed Drift Duel / Elimination of the Riyadh day per mode.

## 2. `GET /matches/:id/result` and socket `match:result` — now filled

Same contract `MatchResult` (`contract/sultanx-match.v1.schema.json`). New: `rc.from_exp`, `rc.base_pay` (additive), `rxp` block.

```json
{
  "data": {
    "match_id": "string", "mode": "string", "status": "string", "notice": "string|null",
    "outcome": "string|null", "position": "number|null", "exit": "string",
    "stats": { "drift_points": "number", "longest_drift_ms": "number", "peak_drift_speed_dkmh": "number",
               "best_single_drift": "number", "drift_count": "number", "drift_ms": "number", "active_ms": "number" },
    "exp": { "lines": [ { "id": "string", "input": "number|string|boolean", "exp": "number" } ],
             "base": "number", "position_multiplier_pct": "number", "final": "number" },
    "rc": { "base": "number", "from_exp": "number", "base_pay": "number", "prosperity_index": "number", "granted": "number" },
    "lxp": { "base": "number", "multiplier": "number", "granted": "number", "cap": "number|null", "today": "number|null" },
    "rxp": { "lines": [ { "id": "string", "rxp": "number" } ], "total": "number",
             "before": { "rank": "string", "sub_tier": "number|null", "rank_xp": "number" },
             "after": { "rank": "string", "sub_tier": "number|null", "rank_xp": "number" },
             "promoted": "string|null" },
    "standings": [ { "slot": "number", "player_id": "string", "display_name": "string", "drift_points": "number", "position": "number|null" } ]
  }
}
```

```json
{
  "data": {
    "match_id": "6ae0310f49630e1368d9f9b9", "mode": "drift_duel", "status": "settled", "notice": null,
    "outcome": "win", "position": 1, "exit": "finished",
    "stats": { "drift_points": 8000, "longest_drift_ms": 38000, "peak_drift_speed_dkmh": 1580,
               "best_single_drift": 3800, "drift_count": 3, "drift_ms": 80000, "active_ms": 120000 },
    "exp": { "lines": [ { "id": "DP-01", "input": 8000, "exp": 16 }, { "id": "DP-02", "input": 38, "exp": 10 },
                        { "id": "DP-03", "input": 158, "exp": 12 }, { "id": "MO-01", "input": "win", "exp": 30 },
                        { "id": "MO-02", "input": 3, "exp": 10 }, { "id": "EB-01", "input": true, "exp": 15 } ],
             "base": 93, "position_multiplier_pct": 100, "final": 93 },
    "rc": { "base": 28, "from_exp": 18, "base_pay": 10, "prosperity_index": 1, "granted": 28 },
    "lxp": { "base": 93, "multiplier": 1, "granted": 93 },
    "rxp": { "lines": [ { "id": "BASE", "rxp": 25 }, { "id": "DP", "rxp": 10 }, { "id": "SINGLE_DRIFT", "rxp": 8 },
                        { "id": "SPEED", "rxp": 3 }, { "id": "STREAK", "rxp": 10 } ],
             "total": 56, "before": { "rank": "salik", "sub_tier": null, "rank_xp": 97 },
             "after": { "rank": "salik", "sub_tier": null, "rank_xp": 153 }, "promoted": null },
    "standings": [ { "slot": 0, "player_id": "4417201183", "display_name": "Guest#3302188", "drift_points": 8000, "position": 1 },
                   { "slot": 1, "player_id": "0882140671", "display_name": "Guest#9011737", "drift_points": 5000, "position": 2 } ]
  }
}
```

- `status`: `pending` until settled; `held` → `notice: "under_review"`; `voided` → `notice: "validation_issue"` (never the exact trigger, AC-R12).
- `rxp`: `null` for unranked (custom, Training, Club) and unpaid results. Lines: Duel `BASE`, `RANK_DIFF` (only when ≠ 0), `DP`, `SINGLE_DRIFT`, `SPEED`, `STREAK`; Elimination `BASE` (placement), `DP`, `SINGLE_DRIFT`, `SPEED`, `FINAL3`, `OUTLAST_HIGHER`, `OUTLAST_SAME`; a quit/disconnect is one `QUIT`/`DISCONNECT` line; `FLOOR` (+n) shows RXP the rank floor absorbed (RA #11). `promoted`: `sub_tier` | `full_rank` | null.
- Training: `exp.lines = [{ "id": "TR-07", "input": <points>, "exp": <LXP> }]`, `lxp.cap` 150 and `lxp.today`; `rc` and `rxp` empty.
- Socket `match:result`: the same object (without the `data` wrapper), once per participant.

## 3. Elimination cuts (T19): `POST /matches/:id/cuts/:window`

Headers: `Authorization` + `X-Match-Ticket`. Call at 2:00, 3:00, 4:00, 5:00 (windows 1–4) after flushing telemetry up to the window end. The first decision is stored; every caller gets the same answer.

```json
{ "data": { "window": "number", "end_tick": "number", "cut": ["number"], "position": "number|null", "draw": "boolean", "match_over": "boolean" } }
```
```json
{ "data": { "window": 1, "end_tick": 2400, "cut": [2], "position": 5, "draw": false, "match_over": false } }
```

- Ties: every tied-lowest slot is cut and takes the better position they span (R16). All tied → `cut: []`, `draw: true`, `match_over: true` (R17).
- 409 `CUT_TOO_EARLY` (`retry_after_ms`) before the window end; 409 `CUT_PENDING` (`retry_after_ms`) while a racing slot's telemetry does not reach the window end (waits up to 3 s, then decides with what arrived); 400 `CUT_NOT_ELIMINATION` / `CUT_BAD_WINDOW`.
- Settlement re-scores the whole match with the same rules.

## 4. Bots (T16, Q-1)

- `POST /matches/:id/start { ai_fill }` (auto rooms, after `bot_fill_at`) now leases **permanent bot accounts**: the roster AI slot carries a real `player_id` and `display_name` (`Player#` + 7 digits) and the **human's rank** (RA #30). `ai: { seed, profile }` stays (master only; never show it). `profile` = the rank name.
- The server owns the bot's score: `GET /matches/:id/bot-trace` (ticket header) →

```json
{ "data": [ { "slot": "number", "points_per_s": ["number"] } ] }
```
```json
{ "data": [ { "slot": 1, "points_per_s": [0, 0, 40, 120, 200, "…120 values (Duel) / 300 (Elimination)"] } ] }
```
  The master shows `points_per_s[second]` as the bot's live score; the result `standings` use the same trace.
- Bots never progress (no ledger rows, no rank change). They can appear in Recent Players.

## 5. Training (T23): `GET /training/today`

```json
{ "data": { "lxp_today": "number", "cap": "number", "capped": "boolean", "all_time_best": "number" } }
```
```json
{ "data": { "lxp_today": 90, "cap": 150, "capped": false, "all_time_best": 8000 } }
```
A Training ticket (`mode: training`, `room_kind: solo`) settles at `/finish` (or the 2-h deadline): LXP = floor(points ÷ 200), capped at 150 per Riyadh day (partial credit), no RC/RXP. `all_time_best` = best single drift (TR-06).

## 6. Other changes

- Promotion RC: every full-rank promotion (also from the legacy client settle) now pays `economy.rank_promotion_rc` once per (player, season, rank), plus the first-ever item (MF5 keys).
- Profile / match history: a server-settled match writes the `match-history` row (`_id` = match id, `roomId` = `server:<id>`) and the player's `match-player-data` row with server values (`coins` = RC granted, `xp` = LXP granted).
- Analytics: the server emits EV-002 `match_end` with server values (mode, room_type, result, position, drift_pts, longest_drift_s, peak_speed_kmh, rank_xp_delta, rc_earned, duration_s, streak, first_of_day). The client keeps sending its device params (mmr_gap, fps_bucket, desync_flag).
- Migration `20261027051630-g01MatchSettle` (indexes only; matches, bot_accounts, training_bests).
- The legacy `PATCH /match-player-data/update` still works (T30 cut-over flag `AUTHORITY_V2_ENFORCED` unchanged).

## Unity checklist

- [ ] Results (PST/G06) from `MatchResult` only: EXP lines, `rc.from_exp` + `rc.base_pay` rows, `lxp`, `rxp` block; no client EXP/RC (delete `GameModeExp` maths, `RewardsUI` `MAX_LEVEL = 100`).
- [ ] Poll `GET /matches/:id/result` (or listen to `match:result`) until `status ≠ pending`; show `notice` texts for `held`/`voided`.
- [ ] Elimination: master calls `/cuts/:window` at each window end and applies `cut` / `position` / `draw` / `match_over`; retry on 409 with `retry_after_ms`.
- [ ] AI slots: show `player_id` / `display_name` / rank like a player; drive the bot HUD score from `/bot-trace`.
- [ ] Training: show `GET /training/today` (`lxp_today / cap`, greyed when `capped`) and `all_time_best`.
- [ ] Never send xp/coins/totals; `client_summary` and `hud.points_total` are display values for divergence checks.
