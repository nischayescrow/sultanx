# Live API test report — match-player-data @ http://64.227.171.181:5000

Generated: 2026-08-26  
Script: `backend/scripts/live-match-player-full-test.mjs`  
Raw JSON: `backend/scripts/live-test-output/`

## Verdict

| Area | Result |
|------|--------|
| Scoreboard vs score-config (DD / EL / FTP / Training) | **PASS** (10/10 cases) |
| All 35 achievement unlocks in `userAchieved` | **PASS** (31 in first pass + 4 elim tiers on retry) |
| Level-up `levelPopUp` in update response | **PASS** (levels 2–24 live; catalog 1–51 OK) |
| Rank promote/demote (via `/player-rank-state/user`) | **PASS** (`rankProgress` correctly absent) |
| match-history + match-player-data timings | **Measured** (see below) |

---

## 1. Scoreboard calculation

All cases matched server `scoreBoard` to formulas from live active score-config.

| Case | Mode | Expected total_xp | Actual | ms |
|------|------|-------------------|--------|-----|
| Win + first-of-day | DriftDual | 135 | 135 | 533 |
| Loss streak reset | DriftDual | 28 | 28 | 511 |
| Win streak build | DriftDual | 75 | 75 | 504 |
| Win streak #2 XP | DriftDual | 89 | 89 | 521 |
| Input caps clamp | DriftDual | 194 | 194 | 516 |
| Win + playTime | Eliminate | 145 | 145 | 546 |
| Loss mid place | Eliminate | 45 | 45 | 527 |
| Drift-only (flags off) | FreeToPlay | 32 | 32 | 307 |
| Over-cap clamp | FreeToPlay | 125 | 125 | 436 |
| High-cap win | Training | 209 | 209 | 498 |

Also verified: second settle → `Match already settled`; `rankProgress` **not** in response.

Live config notes:
- **DriftDual**: match/streak/first-day ON; playTime OFF; drift cap 10k
- **Eliminate**: playTime ON (0.06/s); drift cap 10k
- **FreeToPlay**: all bonus flags OFF; driftPointsPerExp 2500; drift cap 2500
- **Training**: large caps; used for level XP grind

---

## 2. Achievements (35/35)

Unlocks returned in `PATCH /match-player-data/update` → `userAchieved[]`.

| Family | Tiers | How unlocked |
|--------|-------|--------------|
| WIN_MICRO_CHALLENGES | 1–5 | 1 match with 500 `microChlWon` |
| DRIFT_POINTS | 1–5 | 1 match `drift_score: 5_000_000` |
| PHOTO_SNAPS | 1–5 | 500 FTP matches `photoSnaps: true` |
| WIN_DUELS | 1–5 | 500 DD wins |
| WIN_IN_ROW | 1–5 | same consecutive DD wins |
| WIN_ELIMINATION | 1–5 | 500 EL wins (retry after transient fail @135) |
| STAY_TOP_2 | 1–5 | same EL matches `stayTop2: true` |

Transient failure: first elim run aborted at match #135 (`settle` undefined). Retry with backoff unlocked T4–T5 for both EL families. All tiers appeared in `userAchieved` at threshold crossings.

---

## 3. Level up (1–51)

| Check | Result |
|-------|--------|
| `GET /playerlevel/findall` | **51** levels; L1 reqXp=0; L51 reqXp=**6,543,931**; monotonic |
| `levelPopUp` on settle | Present on level-up; shape `{ current_level, assetType, assetId, amt_text }` |
| Live climb (Training max XP) | Popups for levels **2,4–24** in 120 matches; final user level ≈24 |

Notes:
- Multi-level jump in one settle returns **only the final** `levelPopUp` (e.g. 2→4 skipped showing 3) — by design in `applyLevelUpsFromUser`.
- Full 1→51 live would need ~6.5M wallet XP (~thousands of max-XP matches); not practical in one run. Mechanism + catalog verified; live popups through mid-20s.

---

## 4. Rank progression

`rankProgress` remains commented out on settle response (confirmed absent).

Verified via `GET /player-rank-state/user` before/after settles:

| Inferred event | Observed |
|----------------|----------|
| FULL_RANK_PROMOTE | Salik(6) → Saqr(5) sub I (+ shield) |
| SUB_TIER_PROMOTE | Saqr I → II |
| SUB_TIER_DEMOTE | Saqr II → I (quit/loss RankXP) |
| SHIELD_ABSORB | shield cleared, floor at Saqr I / 0 bar XP |
| Elimination RankXP | cumXp rose on EL wins |

Rank ladder logic on live server matches prior sheet/sim expectations for promote/demote/shield.

---

## 5. API response times (cold ≈ 1st hit / warm ≈ repeat)

No Redis FLUSH available over public HTTP; warm = immediate re-hit.

| API | Cold ms | Warm avg ms |
|-----|---------|-------------|
| POST /match-history/create | 396 | 332 |
| GET /match-history/find/:id | 86 | 73 |
| GET /match-history/room/:id | 126 | 80 |
| PATCH /match-history/update/:id | 98 | 110 |
| PATCH /match-player-data/update (create+settle) | 875 | 849 |
| PATCH /match-player-data/update (settle-only) | 514 | 513 |
| GET /match-player-data/user | 129 | 128 |
| GET /match-player-data/user-stats | 137 | 123 |

Cached GETs (find/room) show clearest cold→warm drop (~15–45ms). Settle path is DB-heavy (~500ms settle-only); little Redis benefit.

---

## Re-run

```bash
cd backend
node scripts/live-match-player-full-test.mjs
node scripts/live-match-player-full-test.mjs --phase=score,timings
node scripts/live-match-player-full-test.mjs --skip-heavy   # lighter achievement sample
```
