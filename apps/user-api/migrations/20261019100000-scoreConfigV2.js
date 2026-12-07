/**
 * Adds reward rules v2 (the GDD reward tables as data, P1 T08) to the ACTIVE
 * `scoreConfigs` row of Drift Duel, Elimination, Training and Drift Club.
 * Modes are found by `gameModes.code` (migration 20261017120000). Rows that
 * already have `rules` are left alone; legacy fields are not touched.
 * Restart the API afterwards so the Redis copy of the active config is refreshed.
 *
 * Must equal `src/modules/score-config/defaults/default-reward-rules.ts`
 * (a spec compares them).
 */
const MODES = 'gameModes';
const CONFIGS = 'scoreConfigs';

const DP02_BANDS = [
  { from: 0, exp: 0 },
  { from: 5000, exp: 3 },
  { from: 10000, exp: 6 },
  { from: 20000, exp: 10 },
  { from: 40000, exp: 16 },
  { from: 60000, exp: 20 },
];
const DP03_BANDS = [
  { from: 0, exp: 0 },
  { from: 720, exp: 4 },
  { from: 1080, exp: 8 },
  { from: 1440, exp: 12 },
  { from: 1800, exp: 15 },
];
const DP_LINES = ['DP-01', 'DP-02', 'DP-03'];

const RULES = {
  drift_duel: {
    v: 2,
    mode: 'drift_duel',
    source: 'gdd',
    rc_divisor: 5,
    min_drift_points_to_pay: 0,
    dp01: { points_per_exp: 500, max_exp: 40 },
    dp02_bands: DP02_BANDS,
    dp03_bands: DP03_BANDS,
    mo01: { win: 30, draw: 18, loss: 10, draw_tolerance_bp: 50 },
    mo02_tiers: [
      { min_wins: 2, exp: 5 },
      { min_wins: 3, exp: 10 },
      { min_wins: 4, exp: 15 },
      { min_wins: 5, exp: 20 },
    ],
    eb01_exp: 15,
    void_opponent_outcome: 'opponent_wins',
    leaver: {
      quit: { exp_lines: DP_LINES, position: null, apply_multiplier: false },
      disconnect: {
        exp_lines: DP_LINES,
        position: null,
        apply_multiplier: false,
      },
    },
  },
  elimination: {
    v: 2,
    mode: 'elimination',
    source: 'gdd',
    rc_divisor: 5,
    min_drift_points_to_pay: 0,
    dp01: { points_per_exp: 1500, max_exp: 30 },
    dp02_bands: DP02_BANDS,
    dp03_bands: DP03_BANDS,
    sv01: [20, 15, 10, 5, 0],
    mo02_tiers: [
      { min_wins: 2, exp: 8 },
      { min_wins: 3, exp: 14 },
      { min_wins: 4, exp: 20 },
    ],
    eb01_exp: 15,
    position_multiplier_pct: [100, 75, 55, 40, 30],
    draw_policy: 'best_spanned_position',
    leaver: {
      quit: {
        exp_lines: [...DP_LINES, 'SV-01'],
        position: 'lowest_open',
        apply_multiplier: true,
      },
      disconnect: {
        exp_lines: [...DP_LINES, 'SV-01'],
        position: 'lowest_open',
        apply_multiplier: true,
      },
    },
  },
  training: {
    v: 2,
    mode: 'training',
    source: 'gdd',
    training: {
      points_per_lxp: 200,
      daily_cap_lxp: 150,
      rounding: 'floor_per_session',
      cap_day: 'conversion_day',
    },
  },
  drift_club: {
    v: 2,
    mode: 'drift_club',
    source: 'gdd',
    club: {
      prizes_rc: [3, 2, 1],
      daily_cap_rc: 30,
      min_humans: 2,
      public_only: true,
      tie_policy: 'share_higher_skip_next',
    },
  },
};

module.exports = {
  RULES,

  async up(db) {
    for (const [code, rules] of Object.entries(RULES)) {
      const mode = await db.collection(MODES).findOne({ code });
      if (!mode) continue;
      await db
        .collection(CONFIGS)
        .updateMany(
          { gameMode: mode._id, status: 'active', rules: { $exists: false } },
          { $set: { rules } },
        );
    }
  },

  async down(db) {
    await db
      .collection(CONFIGS)
      .updateMany(
        { 'rules.v': 2, 'rules.source': 'gdd' },
        { $unset: { rules: '' } },
      );
  },
};
