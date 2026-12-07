/**
 * Every distinct Drift Duel row (result + RankXP + modifiers) from the GDD
 * Rank_Simulation match logs (Good / Average / Bad), transcribed verbatim with
 * the rank held before the match (from the previous log row). Rows marked
 * with demotion or shield notes are excluded (that model was removed by
 * Rank_Algorithm rules 11-14). Used by rank-simulation-replay.spec.ts.
 */
export const RANK_SIMULATION_DD_ROWS: ReadonlyArray<{
  log: string;
  rankBefore: string;
  line: string;
}> = [
  {
    log: 'Good',
    rankBefore: 'SALIK',
    line: '001 | W1 | 1 | Drift Duel | DD · Win | +43 | DP +10 · Speed +3 · Single Drift +5 | 43 | SALIK | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SALIK',
    line: '002 | W1 | 1 | Drift Duel | DD · Win | +50 | Rank diff ×1.2 · DP +10 · Speed +3 · Single Drift +2 · Streak ×2 +5 | 93 | SALIK | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SALIK',
    line: '003 | W1 | 1 | Drift Duel | DD · Loss | -8 | Low-rank cushion (loss −8) | 85 | SALIK | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SALIK',
    line: '004 | W1 | 1 | Drift Duel | DD · Win | +46 | DP +10 · Speed +3 · Single Drift +8 | 131 | SALIK | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SALIK',
    line: '008 | W1 | 2 | Drift Duel | DD · Win | +44 | DP +6 · Speed +5 · Single Drift +8 | 221 | SALIK | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SALIK',
    line: '009 | W1 | 2 | Drift Duel | DD · Win | +47 | DP +10 · Speed +5 · Single Drift +2 · Streak ×2 +5 | 268 | SALIK | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SALIK',
    line: '010 | W1 | 2 | Drift Duel | DD · Win | +53 | DP +10 · Speed +3 · Single Drift +5 · Streak ×3 +10 | 321 | SAQR | I | ↑ SAQR!',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '011 | W1 | 2 | Drift Duel | DD · Win | +56 | DP +6 · Speed +5 · Single Drift +5 · Streak ×4 +15 | 377 | SAQR | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '012 | W1 | 2 | Drift Duel | DD · Win | +64 | Rank diff ×1.2 · DP +6 · Speed +3 · Single Drift +5 · Streak ×5 +20 | 441 | SAQR | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '015 | W1 | 3 | Drift Duel | DD · Loss | -4 | Low-rank cushion (loss −8) · Rank diff ×1.2 · DP +6 | 523 | SAQR | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '016 | W1 | 3 | Drift Duel | DD · Win | +48 | DP +10 · Speed +5 · Single Drift +8 | 571 | SAQR | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '017 | W1 | 3 | Drift Duel | DD · Loss | -2 | Low-rank cushion (loss −8) · DP +6 | 569 | SAQR | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '018 | W1 | 3 | Drift Duel | DD · Win | +51 | Rank diff ×1.2 · DP +10 · Speed +3 · Single Drift +8 | 620 | SAQR | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '019 | W1 | 3 | Drift Duel | DD · Win | +47 | Rank diff ×0.85 · DP +10 · Speed +3 · Single Drift +8 · Streak ×2 +5 | 667 | SAQR | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '022 | W1 | 4 | Drift Duel | DD · Win | +54 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +8 · Streak ×3 +10 | 803 | SAQR | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '023 | W1 | 4 | Drift Duel | DD · Win | +53 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +2 · Streak ×4 +15 | 856 | SAQR | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '024 | W1 | 4 | Drift Duel | DD · Win | +64 | DP +6 · Speed +5 · Single Drift +8 · Streak ×5 +20 | 920 | SAQR | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '026 | W1 | 4 | Drift Duel | DD · Win | +38 | Rank diff ×0.85 · DP +6 · Speed +3 · Single Drift +8 | 950 | SAQR | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '031 | W1 | 5 | Drift Duel | DD · Win | +46 | DP +6 · Speed +5 · Single Drift +5 · Streak ×2 +5 | 1,129 | SAQR | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '032 | W1 | 5 | Drift Duel | DD · Win | +63 | Rank diff ×1.2 · DP +10 · Speed +5 · Single Drift +8 · Streak ×3 +10 | 1,192 | SAQR | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '033 | W1 | 5 | Drift Duel | DD · Win | +60 | DP +10 · Speed +5 · Single Drift +5 · Streak ×4 +15 | 1,252 | SAQR | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '036 | W1 | 6 | Drift Duel | DD · Win | +61 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +5 · Streak ×5 +20 | 1,411 | SAQR | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '043 | W1 | 7 | Drift Duel | DD · Win | +56 | Rank diff ×1.4 · DP +10 · Speed +3 · Single Drift +8 | 1,577 | SAQR | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '044 | W1 | 7 | Drift Duel | DD · Win | +46 | Rank diff ×0.7 · DP +10 · Speed +5 · Single Drift +8 · Streak ×2 +5 | 1,623 | SAQR | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'SAQR',
    line: '045 | W1 | 7 | Drift Duel | DD · Win | +50 | DP +10 · Speed +3 · Single Drift +2 · Streak ×3 +10 | 1,673 | SAQR | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '057 | W2 | 2 | Drift Duel | DD · Win | +47 | Rank diff ×1.2 · DP +10 · Speed +5 · Single Drift +2 | 1,859 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '058 | W2 | 2 | Drift Duel | DD · Win | +43 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +2 · Streak ×2 +5 | 1,902 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '059 | W2 | 2 | Drift Duel | DD · Win | +56 | DP +10 · Speed +3 · Single Drift +8 · Streak ×3 +10 | 1,958 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '060 | W2 | 2 | Drift Duel | DD · Win | +59 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +8 · Streak ×4 +15 | 2,017 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '061 | W2 | 2 | Drift Duel | DD · Win | +65 | DP +10 · Speed +5 · Single Drift +5 · Streak ×5 +20 | 2,082 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '064 | W2 | 3 | Drift Duel | DD · Win | +70 | Rank diff ×1.2 · DP +10 · Speed +5 · Single Drift +5 · Streak ×5 +20 | 2,206 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '065 | W2 | 3 | Drift Duel | DD · Win | +61 | DP +6 · Speed +5 · Single Drift +5 · Streak ×5 +20 | 2,267 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '066 | W2 | 3 | Drift Duel | DD · Loss | -15 | Base result | 2,252 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '068 | W2 | 3 | Drift Duel | DD · Win | +51 | DP +10 · Speed +3 · Single Drift +8 · Streak ×2 +5 | 2,347 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '071 | W2 | 4 | Drift Duel | DD · Loss | -9 | DP +6 | 2,390 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '072 | W2 | 4 | Drift Duel | DD · Win | +42 | Rank diff ×0.85 · DP +10 · Speed +3 · Single Drift +8 | 2,432 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '073 | W2 | 4 | Drift Duel | DD · Win | +49 | DP +6 · Speed +5 · Single Drift +8 · Streak ×2 +5 | 2,481 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '074 | W2 | 4 | Drift Duel | DD · Loss | -18 | Rank diff ×1.2 | 2,463 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '075 | W2 | 4 | Drift Duel | DD · Win | +37 | Rank diff ×0.85 · DP +6 · Speed +5 · Single Drift +5 | 2,500 | FURSAN | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '079 | W2 | 5 | Drift Duel | DD · Win | +45 | DP +10 · Speed +5 · Single Drift +5 | 2,626 | FURSAN | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '080 | W2 | 5 | Drift Duel | DD · Win | +49 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +8 · Streak ×2 +5 | 2,675 | FURSAN | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '085 | W2 | 6 | Drift Duel | DD · Win | +45 | Rank diff ×0.85 · DP +6 · Speed +5 · Single Drift +8 · Streak ×2 +5 | 2,811 | FURSAN | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '086 | W2 | 6 | Drift Duel | DD · Win | +61 | Rank diff ×1.2 · DP +10 · Speed +3 · Single Drift +8 · Streak ×3 +10 | 2,872 | FURSAN | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '087 | W2 | 6 | Drift Duel | DD · Loss | -15 | Rank diff ×1.4 · DP +6 | 2,857 | FURSAN | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '088 | W2 | 6 | Drift Duel | DD · Loss | -19 | DP -4 | 2,838 | FURSAN | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '096 | W2 | 7 | Drift Duel | DD · Loss | -22 | Rank diff ×1.2 · DP -4 | 3,079 | FURSAN | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '099 | W3 | 1 | Drift Duel | DD · Win | +41 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +5 | 3,190 | FURSAN | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '102 | W3 | 1 | Drift Duel | DD · Win | +48 | DP +10 · Speed +3 · Single Drift +5 · Streak ×2 +5 | 3,277 | FURSAN | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '106 | W3 | 2 | Drift Duel | DD · Win | +42 | DP +10 · Speed +5 · Single Drift +2 | 3,396 | FURSAN | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '113 | W3 | 3 | Drift Duel | DD · Win | +58 | DP +10 · Speed +5 · Single Drift +8 · Streak ×3 +10 | 3,557 | FURSAN | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '114 | W3 | 3 | Drift Duel | DD · Win | +65 | Rank diff ×1.2 · DP +10 · Speed +5 · Single Drift +5 · Streak ×4 +15 | 3,622 | FURSAN | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '115 | W3 | 3 | Drift Duel | DD · Win | +56 | Rank diff ×0.85 · DP +10 · Speed +3 · Single Drift +2 · Streak ×5 +20 | 3,678 | FURSAN | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '116 | W3 | 3 | Drift Duel | DD · Win | +71 | Rank diff ×1.2 · DP +10 · Speed +3 · Single Drift +8 · Streak ×5 +20 | 3,749 | FURSAN | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '117 | W3 | 3 | Drift Duel | DD · Win | +68 | DP +10 · Speed +5 · Single Drift +8 · Streak ×5 +20 | 3,817 | FURSAN | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'FURSAN',
    line: '121 | W3 | 4 | Drift Duel | DD · Win | +66 | DP +10 · Speed +3 · Single Drift +8 · Streak ×5 +20 | 3,993 | FURSAN | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '127 | W3 | 5 | Drift Duel | DD · Win | +47 | DP +6 · Speed +3 · Single Drift +8 · Streak ×2 +5 | 4,227 | AMEER | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '129 | W3 | 5 | Drift Duel | DD · Win | +57 | Rank diff ×0.85 · DP +10 · Speed +3 · Single Drift +8 · Streak ×4 +15 | 4,340 | AMEER | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '131 | W3 | 5 | Drift Duel | DD · Loss | -12 | Rank diff ×1.2 · DP +6 | 4,319 | AMEER | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '138 | W3 | 6 | Drift Duel | DD · Win | +51 | Rank diff ×1.2 · DP +6 · Speed +5 · Single Drift +5 · Streak ×2 +5 | 4,587 | AMEER | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '141 | W3 | 7 | Drift Duel | DD · Win | +55 | DP +10 · Speed +5 · Single Drift +5 · Streak ×3 +10 | 4,726 | AMEER | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '142 | W3 | 7 | Drift Duel | DD · Win | +66 | Rank diff ×1.2 · DP +10 · Speed +3 · Single Drift +8 · Streak ×4 +15 | 4,792 | AMEER | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '144 | W3 | 7 | Drift Duel | DD · Win | +45 | Rank diff ×1.2 · DP +10 · Speed +3 · Single Drift +2 | 4,828 | AMEER | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '145 | W3 | 7 | Drift Duel | DD · Win | +50 | DP +10 · Speed +5 · Single Drift +5 · Streak ×2 +5 | 4,878 | AMEER | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '148 | W4 | 1 | Drift Duel | DD · Win | +54 | Rank diff ×1.2 · DP +6 · Speed +3 · Single Drift +5 · Streak ×3 +10 | 5,030 | AMEER | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '150 | W4 | 1 | Drift Duel | DD · Win | +47 | Rank diff ×1.2 · DP +6 · Speed +3 · Single Drift +8 | 5,068 | AMEER | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '152 | W4 | 1 | Drift Duel | DD · Win | +61 | Rank diff ×1.4 · DP +6 · Speed +5 · Single Drift +5 · Streak ×3 +10 | 5,175 | AMEER | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '164 | W4 | 3 | Drift Duel | DD · Win | +49 | Rank diff ×1.2 · DP +6 · Speed +5 · Single Drift +8 | 5,662 | AMEER | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '165 | W4 | 3 | Drift Duel | DD · Win | +39 | Rank diff ×0.85 · DP +6 · Speed +5 · Single Drift +2 · Streak ×2 +5 | 5,701 | AMEER | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '169 | W4 | 4 | Drift Duel | DD · Win | +54 | Rank diff ×0.7 · DP +10 · Speed +3 · Single Drift +8 · Streak ×4 +15 | 5,867 | AMEER | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '172 | W4 | 4 | Drift Duel | DD · Win | +73 | Rank diff ×1.2 · DP +10 · Speed +5 · Single Drift +8 · Streak ×5 +20 | 6,072 | AMEER | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '178 | W4 | 5 | Drift Duel | DD · Win | +44 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +8 | 6,171 | AMEER | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '179 | W4 | 5 | Drift Duel | DD · Win | +53 | DP +10 · Speed +5 · Single Drift +8 · Streak ×2 +5 | 6,224 | AMEER | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '191 | W4 | 7 | Drift Duel | DD · Win | +53 | Rank diff ×0.7 · DP +10 · Speed +5 · Single Drift +5 · Streak ×4 +15 | 6,502 | AMEER | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '194 | W4 | 7 | Drift Duel | DD · Win | +38 | DP +6 · Speed +5 · Single Drift +2 | 6,582 | AMEER | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '197 | W5 | 1 | Drift Duel | DD · Win | +58 | Rank diff ×1.2 · DP +10 · Speed +5 · Single Drift +8 · Streak ×2 +5 | 6,696 | AMEER | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '198 | W5 | 1 | Drift Duel | DD · Win | +51 | DP +6 · Speed +5 · Single Drift +5 · Streak ×3 +10 | 6,747 | AMEER | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'AMEER',
    line: '204 | W5 | 2 | Drift Duel | DD · Win | +48 | Rank diff ×1.2 · DP +10 · Speed +3 · Single Drift +5 | 6,902 | AMEER | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '211 | W5 | 3 | Drift Duel | DD · Win | +63 | Rank diff ×1.4 · DP +10 · Speed +3 · Single Drift +5 · Streak ×3 +10 | 7,165 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '212 | W5 | 3 | Drift Duel | DD · Win | +63 | DP +10 · Speed +5 · Single Drift +8 · Streak ×4 +15 | 7,228 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '225 | W5 | 5 | Drift Duel | DD · Win | +58 | Rank diff ×1.4 · DP +10 · Speed +5 · Single Drift +8 | 7,631 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '226 | W5 | 5 | Drift Duel | DD · Win | +43 | DP +6 · Speed +5 · Single Drift +2 · Streak ×2 +5 | 7,674 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '228 | W5 | 5 | Drift Duel | DD · Win | +34 | Rank diff ×0.7 · DP +6 · Speed +5 · Single Drift +5 | 7,699 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '229 | W5 | 5 | Drift Duel | DD · Win | +41 | Rank diff ×0.85 · DP +10 · Speed +3 · Single Drift +2 · Streak ×2 +5 | 7,740 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '233 | W5 | 6 | Drift Duel | DD · Win | +53 | Rank diff ×1.2 · DP +10 · Speed +5 · Single Drift +8 | 7,846 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '246 | W6 | 1 | Drift Duel | DD · Win | +52 | DP +10 · Speed +5 · Single Drift +2 · Streak ×3 +10 | 8,192 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '247 | W6 | 1 | Drift Duel | DD · Win | +57 | DP +10 · Speed +5 · Single Drift +2 · Streak ×4 +15 | 8,249 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '248 | W6 | 1 | Drift Duel | DD · Loss | -21 | Rank diff ×1.4 | 8,228 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '249 | W6 | 1 | Drift Duel | DD · Win | +42 | DP +6 · Speed +3 · Single Drift +8 | 8,270 | MALIK | I | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '253 | W6 | 2 | Drift Duel | DD · Win | +49 | Rank diff ×0.85 · DP +10 · Speed +3 · Single Drift +5 · Streak ×3 +10 | 8,462 | MALIK | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '254 | W6 | 2 | Drift Duel | DD · Win | +61 | DP +10 · Speed +3 · Single Drift +8 · Streak ×4 +15 | 8,523 | MALIK | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '255 | W6 | 2 | Drift Duel | DD · Win | +64 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +8 · Streak ×5 +20 | 8,587 | MALIK | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '262 | W6 | 3 | Drift Duel | DD · Win | +62 | DP +6 · Speed +3 · Single Drift +8 · Streak ×5 +20 | 8,965 | MALIK | II | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '282 | W6 | 6 | Drift Duel | DD · Win | +67 | Rank diff ×1.2 · DP +10 · Speed +5 · Single Drift +2 · Streak ×5 +20 | 9,833 | MALIK | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '283 | W6 | 6 | Drift Duel | DD · Win | +62 | Rank diff ×0.85 · DP +10 · Speed +3 · Single Drift +8 · Streak ×5 +20 | 9,895 | MALIK | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '288 | W6 | 7 | Drift Duel | DD · Win | +57 | Rank diff ×0.85 · DP +6 · Speed +5 · Single Drift +5 · Streak ×5 +20 | 10,170 | MALIK | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '291 | W6 | 7 | Drift Duel | DD · Win | +42 | Rank diff ×0.85 · DP +6 · Speed +5 · Single Drift +5 · Streak ×2 +5 | 10,243 | MALIK | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '295 | W7 | 1 | Drift Duel | DD · Win | +68 | Rank diff ×1.2 · DP +10 · Speed +5 · Single Drift +8 · Streak ×4 +15 | 10,436 | MALIK | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'MALIK',
    line: '299 | W7 | 1 | Drift Duel | DD · Win | +65 | Rank diff ×1.4 · DP +10 · Speed +5 · Single Drift +5 · Streak ×3 +10 | 10,574 | MALIK | III | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '325 | W7 | 5 | Drift Duel | DD · Win | +58 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +2 · Streak ×5 +20 | 11,494 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '334 | W7 | 6 | Drift Duel | DD · Win | +45 | Rank diff ×0.85 · DP +6 · Speed +3 · Single Drift +5 · Streak ×3 +10 | 11,742 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '346 | W8 | 1 | Drift Duel | DD · Win | +54 | DP +6 · Speed +5 · Single Drift +8 · Streak ×3 +10 | 12,158 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '360 | W8 | 3 | Drift Duel | DD · Win | +51 | Rank diff ×0.7 · DP +10 · Speed +5 · Single Drift +8 · Streak ×3 +10 | 12,569 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '361 | W8 | 3 | Drift Duel | DD · Win | +58 | DP +10 · Speed +3 · Single Drift +5 · Streak ×4 +15 | 12,627 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '365 | W8 | 4 | Drift Duel | DD · Win | +54 | Rank diff ×0.7 · DP +6 · Speed +5 · Single Drift +5 · Streak ×5 +20 | 12,840 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '366 | W8 | 4 | Drift Duel | DD · Win | +62 | DP +10 · Speed +5 · Single Drift +2 · Streak ×5 +20 | 12,902 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '373 | W8 | 5 | Drift Duel | DD · Win | +40 | Rank diff ×0.85 · DP +6 · Speed +5 · Single Drift +8 | 13,000 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '396 | W9 | 1 | Drift Duel | DD · Win | +44 | DP +6 · Speed +3 · Single Drift +5 · Streak ×2 +5 | 13,637 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '400 | W9 | 2 | Drift Duel | DD · Win | +33 | Rank diff ×0.7 · DP +10 · Speed +3 · Single Drift +2 | 13,751 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '403 | W9 | 2 | Drift Duel | DD · Win | +56 | Rank diff ×0.85 · DP +10 · Speed +5 · Single Drift +5 · Streak ×4 +15 | 13,904 | SULTAN X | — | —',
  },
  {
    log: 'Good',
    rankBefore: 'SULTAN X',
    line: '404 | W9 | 2 | Drift Duel | DD · Win | +60 | Rank diff ×0.85 · DP +6 · Speed +5 · Single Drift +8 · Streak ×5 +20 | 13,964 | SULTAN X | — | —',
  },
  {
    log: 'Average',
    rankBefore: 'SALIK',
    line: '001 | W1 | 1 | Drift Duel | DD · Win | +33 | DP +6 · Single Drift +2 | 33 | SALIK | — | —',
  },
  {
    log: 'Average',
    rankBefore: 'SALIK',
    line: '002 | W1 | 1 | Drift Duel | DD · Win | +41 | DP +6 · Single Drift +5 · Streak ×2 +5 | 74 | SALIK | — | —',
  },
  {
    log: 'Average',
    rankBefore: 'SALIK',
    line: '003 | W1 | 1 | Drift Duel | DD · Win | +37 | Single Drift +2 · Streak ×3 +10 | 111 | SALIK | — | —',
  },
  {
    log: 'Average',
    rankBefore: 'SALIK',
    line: '004 | W1 | 1 | Drift Duel | DD · Win | +51 | DP +6 · Speed +3 · Single Drift +2 · Streak ×4 +15 | 162 | SALIK | — | —',
  },
  {
    log: 'Average',
    rankBefore: 'SALIK',
    line: '009 | W1 | 2 | Drift Duel | DD · Win | +30 | Single Drift +5 | 216 | SALIK | — | —',
  },
  {
    log: 'Average',
    rankBefore: 'SALIK',
    line: '010 | W1 | 2 | Drift Duel | DD · Win | +31 | DP -4 · Single Drift +5 · Streak ×2 +5 | 247 | SALIK | — | —',
  },
  {
    log: 'Average',
    rankBefore: 'SALIK',
    line: '012 | W1 | 2 | Drift Duel | DD · Win | +33 | Rank diff ×1.2 · Speed +3 | 272 | SALIK | — | —',
  },
  {
    log: 'Average',
    rankBefore: 'SALIK',
    line: '015 | W1 | 3 | Drift Duel | DD · Win | +35 | Speed +3 · Single Drift +2 · Streak ×2 +5 | 329 | SAQR | I | ↑ SAQR!',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '016 | W1 | 3 | Drift Duel | DD · Win | +41 | Rank diff ×1.2 · DP -4 · Speed +3 · Single Drift +2 · Streak ×3 +10 | 370 | SAQR | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '017 | W1 | 3 | Drift Duel | DD · Win | +56 | Rank diff ×1.2 · DP +6 · Single Drift +5 · Streak ×4 +15 | 426 | SAQR | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '018 | W1 | 3 | Drift Duel | DD · Win | +63 | Rank diff ×1.4 · DP +6 · Single Drift +2 · Streak ×5 +20 | 489 | SAQR | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '022 | W1 | 4 | Drift Duel | DD · Win | +27 | Rank diff ×0.85 · DP +6 | 576 | SAQR | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '023 | W1 | 4 | Drift Duel | DD · Win | +34 | Rank diff ×1.2 · DP -4 · Speed +3 · Streak ×2 +5 | 610 | SAQR | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '025 | W1 | 4 | Drift Duel | DD · Win | +42 | Single Drift +2 · Streak ×4 +15 | 706 | SAQR | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '026 | W1 | 4 | Drift Duel | DD · Win | +49 | Rank diff ×1.2 · DP -4 · Speed +3 · Streak ×5 +20 | 755 | SAQR | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '029 | W1 | 5 | Drift Duel | DD · Win | +37 | Rank diff ×0.85 · DP -4 · Streak ×5 +20 | 810 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '030 | W1 | 5 | Drift Duel | DD · Win | +50 | Single Drift +5 · Streak ×5 +20 | 860 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '031 | W1 | 5 | Drift Duel | DD · Loss | -11 | Low-rank cushion (loss −8) · Rank diff ×1.4 | 849 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '033 | W1 | 5 | Drift Duel | DD · Win | +29 | Rank diff ×0.85 · DP +6 · Single Drift +2 | 870 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '043 | W1 | 7 | Drift Duel | DD · Win | +32 | Rank diff ×0.85 · DP +6 · Single Drift +5 | 954 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '046 | W1 | 7 | Drift Duel | DD · Win | +39 | DP +6 · Speed +3 · Single Drift +5 | 977 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '047 | W1 | 7 | Drift Duel | DD · Win | +29 | DP -4 · Speed +3 · Streak ×2 +5 | 1,006 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '050 | W2 | 1 | Drift Duel | DD · Win | +45 | Rank diff ×1.2 · Single Drift +5 · Streak ×3 +10 | 1,101 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '054 | W2 | 1 | Drift Duel | DD · Loss | -10 | Low-rank cushion (loss −8) · Rank diff ×1.2 | 1,064 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '057 | W2 | 2 | Drift Duel | DD · Win | +35 | Rank diff ×0.85 · DP +6 · Speed +3 · Single Drift +5 | 1,141 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '058 | W2 | 2 | Drift Duel | DD · Win | +37 | Rank diff ×0.85 · DP +6 · Speed +3 · Single Drift +2 · Streak ×2 +5 | 1,178 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '059 | W2 | 2 | Drift Duel | DD · Win | +39 | Rank diff ×0.85 · DP +6 · Single Drift +2 · Streak ×3 +10 | 1,217 | SAQR | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '065 | W2 | 3 | Drift Duel | DD · Win | +36 | DP +6 · Streak ×2 +5 | 1,301 | SAQR | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '066 | W2 | 3 | Drift Duel | DD · Win | +43 | DP +6 · Single Drift +2 · Streak ×3 +10 | 1,344 | SAQR | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '067 | W2 | 3 | Drift Duel | DD · Win | +45 | Speed +3 · Single Drift +2 · Streak ×4 +15 | 1,389 | SAQR | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '072 | W2 | 4 | Drift Duel | DD · Win | +33 | Speed +3 · Single Drift +5 | 1,457 | SAQR | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '073 | W2 | 4 | Drift Duel | DD · Win | +43 | Rank diff ×1.2 · DP +6 · Single Drift +2 · Streak ×2 +5 | 1,500 | SAQR | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '074 | W2 | 4 | Drift Duel | DD · Win | +43 | Speed +3 · Single Drift +5 · Streak ×3 +10 | 1,543 | SAQR | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '078 | W2 | 5 | Drift Duel | DD · Win | +40 | Rank diff ×0.85 · DP -4 · Speed +3 · Streak ×5 +20 | 1,678 | SAQR | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '079 | W2 | 5 | Drift Duel | DD · Win | +44 | DP -4 · Speed +3 · Streak ×5 +20 | 1,722 | SAQR | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'SAQR',
    line: '082 | W2 | 5 | Drift Duel | DD · Win | +38 | DP +6 · Single Drift +2 · Streak ×2 +5 | 1,785 | SAQR | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '087 | W2 | 6 | Drift Duel | DD · Win | +22 | Rank diff ×0.85 · DP -4 · Single Drift +5 | 1,823 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '088 | W2 | 6 | Drift Duel | DD · Win | +30 | Streak ×2 +5 | 1,853 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '089 | W2 | 6 | Drift Duel | DD · Win | +41 | DP +6 · Streak ×3 +10 | 1,894 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '093 | W2 | 7 | Drift Duel | DD · Loss | -29 | Rank diff ×1.4 · DP -8 | 1,944 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '094 | W2 | 7 | Drift Duel | DD · Win | +44 | Rank diff ×1.2 · DP +6 · Speed +3 · Single Drift +5 | 1,988 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '096 | W2 | 7 | Drift Duel | DD · Win | +26 | Rank diff ×0.85 · Speed +3 · Single Drift +2 | 1,999 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '099 | W3 | 1 | Drift Duel | DD · Win | +38 | Speed +3 · Single Drift +5 · Streak ×2 +5 | 2,069 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '102 | W3 | 1 | Drift Duel | DD · Win | +30 | Rank diff ×0.85 · DP +6 · Speed +3 | 2,059 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '103 | W3 | 1 | Drift Duel | DD · Loss | -23 | DP -8 | 2,036 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '106 | W3 | 2 | Drift Duel | DD · Win | +31 | DP +6 | 2,066 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '108 | W3 | 2 | Drift Duel | DD · Loss | -26 | Rank diff ×1.2 · DP -8 | 2,021 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '110 | W3 | 2 | Drift Duel | DD · Win | +31 | Rank diff ×1.2 · DP -4 · Single Drift +5 | 2,033 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '115 | W3 | 3 | Drift Duel | DD · Win | +41 | Rank diff ×1.4 · DP +6 | 2,169 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '116 | W3 | 3 | Drift Duel | DD · Win | +31 | DP -4 · Speed +3 · Single Drift +2 · Streak ×2 +5 | 2,200 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '121 | W3 | 4 | Drift Duel | DD · Win | +22 | Rank diff ×0.85 · DP -4 · Speed +3 · Single Drift +2 | 2,234 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '127 | W3 | 5 | Drift Duel | DD · Win | +36 | Rank diff ×1.2 · DP -4 · Single Drift +5 · Streak ×2 +5 | 2,330 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '129 | W3 | 5 | Drift Duel | DD · Win | +28 | Speed +3 | 2,339 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '130 | W3 | 5 | Drift Duel | DD · Win | +29 | Rank diff ×0.7 · DP +6 · Streak ×2 +5 | 2,368 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '131 | W3 | 5 | Drift Duel | DD · Win | +36 | DP -4 · Speed +3 · Single Drift +2 · Streak ×3 +10 | 2,404 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '134 | W3 | 6 | Drift Duel | DD · Win | +38 | Rank diff ×0.85 · Single Drift +2 · Streak ×4 +15 | 2,484 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '136 | W3 | 6 | Drift Duel | DD · Win | +38 | Rank diff ×1.2 · DP +6 · Single Drift +2 | 2,499 | FURSAN | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '141 | W3 | 7 | Drift Duel | DD · Win | +32 | Single Drift +2 · Streak ×2 +5 | 2,568 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '144 | W3 | 7 | Drift Duel | DD · Win | +39 | DP +6 · Speed +3 · Streak ×2 +5 | 2,617 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '148 | W4 | 1 | Drift Duel | DD · Win | +39 | DP -4 · Speed +3 · Streak ×4 +15 | 2,747 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '150 | W4 | 1 | Drift Duel | DD · Win | +27 | Single Drift +2 | 2,748 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '151 | W4 | 1 | Drift Duel | DD · Win | +28 | DP -4 · Single Drift +2 · Streak ×2 +5 | 2,776 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '155 | W4 | 2 | Drift Duel | DD · Win | +44 | Rank diff ×0.85 · Speed +3 · Single Drift +5 · Streak ×4 +15 | 2,921 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '158 | W4 | 2 | Drift Duel | DD · Win | +35 | Rank diff ×1.2 · Speed +3 · Single Drift +2 | 2,916 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '162 | W4 | 3 | Drift Duel | DD · Win | +33 | Rank diff ×0.85 · Single Drift +2 · Streak ×3 +10 | 3,001 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '166 | W4 | 3 | Drift Duel | DD · Win | +24 | DP -4 · Speed +3 | 2,976 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '172 | W4 | 4 | Drift Duel | DD · Win | +34 | DP +6 · Speed +3 | 3,022 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '173 | W4 | 4 | Drift Duel | DD · Win | +31 | Rank diff ×0.85 · Speed +3 · Single Drift +2 · Streak ×2 +5 | 3,053 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '178 | W4 | 5 | Drift Duel | DD · Win | +34 | Rank diff ×0.85 · DP +6 · Single Drift +2 · Streak ×2 +5 | 3,097 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '186 | W4 | 6 | Drift Duel | DD · Win | +38 | Rank diff ×1.4 · Speed +3 | 3,159 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '190 | W4 | 7 | Drift Duel | DD · Win | +28 | Rank diff ×1.2 · DP -4 · Single Drift +2 | 3,196 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '198 | W5 | 1 | Drift Duel | DD · Win | +30 | Speed +3 · Single Drift +2 | 3,160 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '206 | W5 | 2 | Drift Duel | DD · Win | +46 | Rank diff ×1.4 · DP +6 · Streak ×2 +5 | 3,259 | FURSAN | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '207 | W5 | 2 | Drift Duel | DD · Win | +48 | Rank diff ×1.2 · DP +6 · Single Drift +2 · Streak ×3 +10 | 3,307 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '219 | W5 | 4 | Drift Duel | DD · Win | +43 | Rank diff ×1.4 · DP +6 · Single Drift +2 | 3,345 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '221 | W5 | 4 | Drift Duel | DD · Win | +30 | Rank diff ×0.85 · DP -4 · Speed +3 · Streak ×3 +10 | 3,412 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '222 | W5 | 4 | Drift Duel | DD · Win | +50 | Rank diff ×1.2 · Speed +3 · Single Drift +2 · Streak ×4 +15 | 3,462 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '227 | W5 | 5 | Drift Duel | DD · Win | +33 | Rank diff ×1.2 · DP -4 · Single Drift +2 · Streak ×2 +5 | 3,567 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '232 | W5 | 6 | Drift Duel | DD · Win | +30 | Rank diff ×1.2 | 3,616 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '242 | W5 | 7 | Drift Duel | DD · Win | +36 | DP +6 · Speed +3 · Single Drift +2 | 3,702 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '243 | W5 | 7 | Drift Duel | DD · Win | +43 | Rank diff ×1.4 · Speed +3 · Streak ×2 +5 | 3,745 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '247 | W6 | 1 | Drift Duel | DD · Win | +46 | DP +6 · Streak ×4 +15 | 3,908 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '254 | W6 | 2 | Drift Duel | DD · Win | +35 | Rank diff ×1.2 · Single Drift +5 | 3,893 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '260 | W6 | 3 | Drift Duel | DD · Win | +41 | DP +6 · Speed +3 · Single Drift +2 · Streak ×2 +5 | 3,946 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '261 | W6 | 3 | Drift Duel | DD · Win | +46 | DP +6 · Speed +3 · Single Drift +2 · Streak ×3 +10 | 3,992 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '262 | W6 | 3 | Drift Duel | DD · Win | +54 | DP +6 · Speed +3 · Single Drift +5 · Streak ×4 +15 | 4,046 | FURSAN | III | —',
  },
  {
    log: 'Average',
    rankBefore: 'FURSAN',
    line: '263 | W6 | 3 | Drift Duel | DD · Win | +46 | DP -4 · Speed +3 · Single Drift +2 · Streak ×5 +20 | 4,092 | AMEER | I | ↑ AMEER!',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '264 | W6 | 3 | Drift Duel | DD · Win | +61 | Rank diff ×1.2 · DP +6 · Speed +3 · Single Drift +2 · Streak ×5 +20 | 4,153 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '268 | W6 | 4 | Drift Duel | DD · Win | +23 | Rank diff ×0.85 · Single Drift +2 | 4,201 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '271 | W6 | 4 | Drift Duel | DD · Win | +36 | DP +6 · Single Drift +5 | 4,248 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '277 | W6 | 5 | Drift Duel | DD · Win | +46 | Rank diff ×1.2 · DP +6 · Speed +3 · Single Drift +2 · Streak ×2 +5 | 4,354 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '283 | W6 | 6 | Drift Duel | DD · Win | +32 | Rank diff ×1.2 · Single Drift +2 | 4,437 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '291 | W6 | 7 | Drift Duel | DD · Win | +34 | Rank diff ×0.85 · Speed +3 · Streak ×3 +10 | 4,600 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '295 | W7 | 1 | Drift Duel | DD · Win | +34 | Rank diff ×1.4 · DP -4 · Speed +3 | 4,650 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '296 | W7 | 1 | Drift Duel | DD · Win | +37 | Rank diff ×0.7 · DP +6 · Speed +3 · Single Drift +5 · Streak ×2 +5 | 4,687 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '306 | W7 | 2 | Drift Duel | DD · Win | +33 | Speed +3 · Streak ×2 +5 | 4,689 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '309 | W7 | 3 | Drift Duel | DD · Win | +53 | Rank diff ×1.4 · DP +6 · Single Drift +2 · Streak ×3 +10 | 4,822 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '310 | W7 | 3 | Drift Duel | DD · Win | +51 | Rank diff ×1.2 · DP +6 · Streak ×4 +15 | 4,873 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '312 | W7 | 3 | Drift Duel | DD · Win | +41 | DP -4 · Streak ×5 +20 | 4,975 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '318 | W7 | 4 | Drift Duel | DD · Win | +29 | Rank diff ×1.2 · DP -4 · Speed +3 | 5,038 | AMEER | I | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '334 | W7 | 6 | Drift Duel | DD · Win | +21 | DP -4 | 5,275 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '337 | W7 | 7 | Drift Duel | DD · Win | +25 | Rank diff ×0.85 · DP -4 · Speed +3 · Streak ×2 +5 | 5,326 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '339 | W7 | 7 | Drift Duel | DD · Win | +39 | Rank diff ×1.2 · DP +6 · Speed +3 | 5,346 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '345 | W8 | 1 | Drift Duel | DD · Loss | -25 | Rank diff ×1.4 · DP -4 | 5,341 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '347 | W8 | 1 | Drift Duel | DD · Win | +17 | Rank diff ×0.7 · DP -4 · Speed +3 | 5,335 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '360 | W8 | 3 | Drift Duel | DD · Win | +26 | DP -4 · Speed +3 · Single Drift +2 | 5,365 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '365 | W8 | 4 | Drift Duel | DD · Win | +48 | DP +6 · Single Drift +2 · Streak ×4 +15 | 5,516 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '366 | W8 | 4 | Drift Duel | DD · Win | +51 | DP +6 · Streak ×5 +20 | 5,567 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '367 | W8 | 4 | Drift Duel | DD · Win | +56 | DP +6 · Single Drift +5 · Streak ×5 +20 | 5,623 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '373 | W8 | 5 | Drift Duel | DD · Win | +46 | Rank diff ×1.4 · DP +6 · Single Drift +5 | 5,627 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '379 | W8 | 6 | Drift Duel | DD · Win | +35 | Single Drift +5 · Streak ×2 +5 | 5,713 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '380 | W8 | 6 | Drift Duel | DD · Win | +59 | Rank diff ×1.4 · DP +6 · Speed +3 · Single Drift +5 · Streak ×3 +10 | 5,772 | AMEER | II | —',
  },
  {
    log: 'Average',
    rankBefore: 'AMEER',
    line: '400 | W9 | 2 | Drift Duel | DD · Win | +44 | Rank diff ×1.2 · DP +6 · Speed +3 · Streak ×2 +5 | 5,829 | AMEER | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SALIK',
    line: '001 | W1 | 1 | Drift Duel | DD · Win | +28 | Speed +1 · Single Drift +2 | 28 | SALIK | — | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SALIK',
    line: '004 | W1 | 1 | Drift Duel | DD · Win | +36 | Rank diff ×1.2 · DP +6 | 48 | SALIK | — | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SALIK',
    line: '005 | W1 | 1 | Drift Duel | DD · Win | +39 | DP +6 · Speed +1 · Single Drift +2 · Streak ×2 +5 | 87 | SALIK | — | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SALIK',
    line: '015 | W1 | 3 | Drift Duel | DD · Win | +38 | Speed +1 · Single Drift +2 · Streak ×3 +10 | 213 | SALIK | — | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SALIK',
    line: '018 | W1 | 3 | Drift Duel | DD · Win | +36 | Rank diff ×1.4 · Speed +1 | 289 | SALIK | — | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SALIK',
    line: '022 | W1 | 4 | Drift Duel | DD · Win | +37 | Rank diff ×1.2 · DP +6 · Speed +1 | 318 | SAQR | I | ↑ SAQR!',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '023 | W1 | 4 | Drift Duel | DD · Win | +31 | Speed +1 · Streak ×2 +5 | 349 | SAQR | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '026 | W1 | 4 | Drift Duel | DD · Win | +41 | Rank diff ×1.2 · DP +6 · Streak ×2 +5 | 415 | SAQR | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '029 | W1 | 5 | Drift Duel | DD · Win | +46 | Rank diff ×1.4 · Speed +1 · Streak ×3 +10 | 461 | SAQR | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '030 | W1 | 5 | Drift Duel | DD · Win | +41 | Rank diff ×1.2 · DP -4 · Streak ×4 +15 | 502 | SAQR | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '032 | W1 | 5 | Drift Duel | DD · Win | +26 | Speed +1 | 518 | SAQR | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '050 | W2 | 1 | Drift Duel | DD · Win | +22 | Rank diff ×0.85 · Speed +1 | 462 | SAQR | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '071 | W2 | 4 | Drift Duel | DD · Win | +30 | Rank diff ×0.7 · Single Drift +2 · Streak ×3 +10 | 603 | SAQR | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '078 | W2 | 5 | Drift Duel | DD · Win | +26 | Rank diff ×1.2 · DP -4 | 686 | SAQR | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '082 | W2 | 5 | Drift Duel | DD · Win | +36 | Speed +1 · Streak ×3 +10 | 772 | SAQR | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '085 | W2 | 6 | Drift Duel | DD · Win | +47 | DP +6 · Speed +1 · Streak ×4 +15 | 823 | SAQR | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '117 | W3 | 3 | Drift Duel | DD · Win | +22 | DP -4 · Speed +1 | 940 | SAQR | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '131 | W3 | 5 | Drift Duel | DD · Win | +33 | Rank diff ×1.2 · Speed +1 · Single Drift +2 | 974 | SAQR | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '134 | W3 | 6 | Drift Duel | DD · Win | +32 | Rank diff ×1.2 · DP -4 · Speed +1 · Streak ×2 +5 | 1,021 | SAQR | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '135 | W3 | 6 | Drift Duel | DD · Win | +35 | Streak ×3 +10 | 1,056 | SAQR | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '138 | W3 | 6 | Drift Duel | DD · Win | +31 | Rank diff ×1.2 · DP -4 · Streak ×2 +5 | 1,110 | SAQR | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '150 | W4 | 1 | Drift Duel | DD · Win | +21 | Rank diff ×0.85 | 1,163 | SAQR | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '152 | W4 | 1 | Drift Duel | DD · Win | +19 | Rank diff ×0.7 · Speed +1 | 1,172 | SAQR | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '157 | W4 | 2 | Drift Duel | DD · Win | +27 | Rank diff ×0.85 · Speed +1 · Streak ×2 +5 | 1,220 | SAQR | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '177 | W4 | 5 | Drift Duel | DD · Win | +25 | Base result | 1,234 | SAQR | II | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '212 | W5 | 3 | Drift Duel | DD · Win | +23 | DP -4 · Single Drift +2 | 1,316 | SAQR | III | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '220 | W5 | 4 | Drift Duel | DD · Win | +31 | Rank diff ×1.2 · Speed +1 | 1,340 | SAQR | III | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '221 | W5 | 4 | Drift Duel | DD · Win | +22 | Rank diff ×0.85 · DP -4 · Streak ×2 +5 | 1,362 | SAQR | III | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '227 | W5 | 5 | Drift Duel | DD · Win | +41 | Rank diff ×0.85 · Streak ×5 +20 | 1,540 | SAQR | III | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '229 | W5 | 5 | Drift Duel | DD · Win | +24 | Rank diff ×0.7 · DP +6 | 1,556 | SAQR | III | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '232 | W5 | 6 | Drift Duel | DD · Win | +38 | Rank diff ×1.2 · Speed +1 · Single Drift +2 · Streak ×2 +5 | 1,602 | SAQR | III | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '303 | W7 | 2 | Drift Duel | DD · Win | +24 | Rank diff ×0.85 · Speed +1 · Single Drift +2 | 1,782 | SAQR | III | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '325 | W7 | 5 | Drift Duel | DD · Win | +32 | DP +6 · Speed +1 | 1,776 | SAQR | III | —',
  },
  {
    log: 'Bad',
    rankBefore: 'SAQR',
    line: '326 | W7 | 5 | Drift Duel | DD · Win | +37 | DP +6 · Speed +1 · Streak ×2 +5 | 1,813 | FURSAN | I | ↑ FURSAN!',
  },
  {
    log: 'Bad',
    rankBefore: 'FURSAN',
    line: '330 | W7 | 6 | Drift Duel | DD · Win | +43 | Rank diff ×1.2 · DP -4 · Single Drift +2 · Streak ×4 +15 | 1,891 | FURSAN | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'FURSAN',
    line: '337 | W7 | 7 | Drift Duel | DD · Win | +18 | Rank diff ×0.85 · DP -4 · Speed +1 | 1,922 | FURSAN | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'FURSAN',
    line: '344 | W8 | 1 | Drift Duel | DD · Win | +25 | Rank diff ×0.7 · Single Drift +2 · Streak ×2 +5 | 1,945 | FURSAN | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'FURSAN',
    line: '360 | W8 | 3 | Drift Duel | DD · Win | +27 | Rank diff ×0.85 · DP -4 · Streak ×3 +10 | 1,903 | FURSAN | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'FURSAN',
    line: '365 | W8 | 4 | Drift Duel | DD · Win | +28 | Rank diff ×0.85 · DP +6 · Speed +1 | 1,888 | FURSAN | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'FURSAN',
    line: '368 | W8 | 4 | Drift Duel | DD · Win | +20 | Rank diff ×0.7 · Single Drift +2 | 1,866 | FURSAN | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'FURSAN',
    line: '375 | W8 | 5 | Drift Duel | DD · Win | +36 | DP -4 · Streak ×4 +15 | 1,978 | FURSAN | I | —',
  },
  {
    log: 'Bad',
    rankBefore: 'FURSAN',
    line: '393 | W9 | 1 | Drift Duel | DD · Win | +29 | Rank diff ×1.2 · DP -4 · Speed +1 · Single Drift +2 | 1,895 | FURSAN | I | —',
  },
];
