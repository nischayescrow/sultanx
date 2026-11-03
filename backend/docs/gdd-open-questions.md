# GDD questions found while restructuring the admin

These are cases where the GDD, DriftGame and the admin disagree. The admin follows DriftGame (the source of truth) until design decides. Each one needs an answer from Ashish.

| # | Topic | GDD says | Code says (DriftGame + admin) |
|---|---|---|---|
| 1 | Plate auction reserve | 1,000 RG minimum bid (Number_Plate_Economy R5–9) | `reservePriceRg` 5,000 with `minBidRg` 1,000 |
| 2 | Plate auction length | 24–72 h | Default 48 h, minimum 1 h |
| 3 | Plate lease length | 2 calendar months (R10–13) | Ends at the season end |
| 4 | Prosperity editor role | Admin or Live-Ops (Lobby_Config R1, R8) | DESIGN (DriftGame registry) |
| 5 | Queue timeout | The queue never times out (Lobby_Config R1) | `lobby.modes.*.queue_timeout_s` exists |
| 6 | Mode switched off before a Custom Room's first match | Room closes at once (Lobby_Config R6) | Plan says after the current match |
| 7 | Drift Club room size | Default 8 (UI HUD-13 mentions 8 or 10) | Registry allows 1–8 |
| 8 | Battle Pass days 29–31 | Repeat week 4 (BP R1, MM R17) | Clashes with BP2 mission numbering and the 2,040 RC budget |
| 9 | Notification remote config | Firebase Remote Config (Notifications › Architecture) | Custom config service, not Firebase (SX-116) |
| 10 | Two-person rule threshold | Above 100k (Data Model, API) vs at 100k (Admin Panel) | Admin uses at 100k |
| 11 | Store price bands | Category bands | Several catalogue items sit outside; admin will warn, not block |
| 12 | Peak Rank Badge | Plan cites Rank_Algorithm R21 | R21 does not exist |
| 13 | Demotion and decay | Removed (Rank_Algorithm R11–15) | Kept in rank config with `enabled: false` |
| 14 | Loss to a higher rank (G-02) | No value given | Multiplier 1.0 placeholder |
| 15 | Player level LXP cost | 100 × level (Level_Rewards) | DriftGame computes it from env `LEVEL_BASE_XP` and `LEVEL_MUTIPLIER`; the admin's `xpToLevel` is unused |
| 16 | Mission rewards | BPXP + RC per mission, owned by a pass | GameData item reward, owned by a season |
| 17 | Season length | 2 calendar months, 2 monthly passes | `totalWeeks` (default 8) |
| 18 | NT-018 cap exemption | Only "won" and "refund" are transactional (Guardrails) | The admin now exempts only those variants; the "ending" alert counts against the cap |
| 19 | Drift Club room length minimum | Default 60 min (Drift Club #59), no minimum given | DriftGame allows 1–240; the admin form uses 6 (shortest room with a join window and one challenge at default timings). A room also needs more than `roam_s` + 170 s for one challenge, so long free roam needs a longer room |
