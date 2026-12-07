/**
 * M03 · rank config to the GDD of 2026-10-21 (Rank_Algorithm Formulas #1–22,
 * decision A9-Q1: ships now, config only).
 *
 * 1. Re-tiers every `player-rank-state` row on the new ladder, keeping its
 *    cumulative RXP. A row's RXP is read on the ladder that was active when
 *    the row was last written: the active config, or an older one reached
 *    through `previousActiveId` (20261017130000 did not re-tier rows, so a
 *    row not written since then is still on the ladder before it). The old values are kept in `m03Retier` so `down` can restore them; rows
 *    that already have it are skipped, so a re-run finishes a partial run.
 *    `users.rank` follows the re-tiered rank for the active season.
 * 2. Activates a new `rankConfigs` version: ladder Salik 200 · Saqr 3×500 ·
 *    Fursan 3×750 · Ameer 3×1,000 · Malik 3×2,000 · Sultan X 5,000 (entries
 *    200 / 1,700 / 3,950 / 6,950 / 12,950); loss to a higher full rank ×0.8;
 *    Salik/Saqr cushion; demotion and decay off. The Drift Duel and
 *    Elimination tables are written in full (Rank_Algorithm sheets), so an
 *    admin test value on the old version does not carry over; `inputCaps`
 *    and any other field do.
 *
 * Run with the API stopped (or restart it at once) and then delete the Redis
 * keys `rankConfig:active` and `playerRankState:*`, so no replica applies the
 * old ladder to a re-tiered row. The full rank reset still happens at the
 * S1 start (Q-2).
 */
const CONFIGS = 'rankConfigs';
const STATES = 'player-rank-state';
const SOURCE = 'gdd-rank-algorithm-2026-10-21';
const BACKUP = 'm03Retier';

// PlayerRankNo: SALIK 6, SAQR 5, FURSAN 4, AMEER 3, MALIK 2, SULTAN_X 1.
const SULTAN_X = 1;
const LADDER = [
  { rank: 6, subTierCount: 0, xpPerSubTier: 200 },
  { rank: 5, subTierCount: 3, xpPerSubTier: 500 },
  { rank: 4, subTierCount: 3, xpPerSubTier: 750 },
  { rank: 3, subTierCount: 3, xpPerSubTier: 1000 },
  { rank: 2, subTierCount: 3, xpPerSubTier: 2000 },
  { rank: 1, subTierCount: 0, xpPerSubTier: 5000 },
];
const ELITE_SINGLE_DRIFT_TIERS = [
  { minScore: 2000, xp: 8 },
  { minScore: 1200, xp: 5 },
  { minScore: 600, xp: 2 },
];
const SPEED_BONUS_TIERS = [
  { minKmh: 160, xp: 5 },
  { minKmh: 130, xp: 3 },
  { minKmh: 100, xp: 1 },
];
/** Rank_Algorithm Drift Duel sheet + Formulas #1–7. */
const DRIFT_DUEL = {
  winBaseXp: 25,
  lossBaseXp: -15,
  drawBaseXp: 5,
  winVs2PlusHigherMult: 1.4,
  winVs1HigherMult: 1.2,
  sameRankMult: 1.0,
  lossVs1LowerMult: 1.2,
  lossVs2PlusLowerMult: 1.4,
  // Loss to a higher full rank ×0.8 (Formulas #3, rule 24).
  lossVs1HigherMult: 0.8,
  lossVs2PlusHigherMult: 0.8,
  winVs1LowerMult: 0.85,
  winVs2PlusLowerMult: 0.7,
  dpDominanceMinRatio: 1.3,
  dpDominanceXp: 10,
  dpEdgeMinRatio: 1.1,
  dpEdgeXp: 6,
  dpMatchedMinRatio: 0.9,
  dpMatchedXp: 0,
  dpBehindMinRatio: 0.7,
  dpBehindXp: -4,
  dpDominatedXp: -8,
  eliteSingleDriftTiers: ELITE_SINGLE_DRIFT_TIERS,
  speedBonusTiers: SPEED_BONUS_TIERS,
  winStreakTiers: [
    { minWins: 2, xp: 5 },
    { minWins: 3, xp: 10 },
    { minWins: 4, xp: 15 },
    { minWins: 5, xp: 20 },
  ],
  quitPenaltyXp: -30,
  disconnectPenaltyXp: -20,
  disconnectGraceSeconds: 90,
};
/** Rank_Algorithm Elimination sheet + Formulas #8–15 (5 players). */
const ELIMINATION = {
  placementXp: [
    { place: 1, xp: 30 },
    { place: 2, xp: 20 },
    { place: 3, xp: 12 },
    { place: 4, xp: 4 },
    { place: 5, xp: 0 },
  ],
  lastPlaceXp: 0,
  dpTop25Xp: 8,
  dpTop50Xp: 3,
  dpBottom50Xp: 0,
  dpBottom25Xp: -5,
  eliteSingleDriftTiers: ELITE_SINGLE_DRIFT_TIERS,
  speedBonusTiers: SPEED_BONUS_TIERS,
  final3SurvivalXp: 5,
  outlastHigherRankXp: 5,
  outlastHigherRankMaxXp: 15,
  outlastSameRankXp: 2,
  outlastSameRankMaxXp: 10,
  quitPreFinal3Xp: -30,
  quitPostFinal3Xp: -15,
  disconnectPenaltyXp: -20,
  disconnectGraceSeconds: 90,
};
const LOW_RANK_CUSHION = { ranks: [6, 5], duelLossBaseXp: -8 };

/** Salik first; one step per sub-tier (single-tier ranks have sub-tier 0). */
function steps(ladder) {
  const out = [];
  let entry = 0;
  for (const tier of [...ladder].sort((a, b) => b.rank - a.rank)) {
    const count = Math.max(1, tier.subTierCount);
    for (let i = 0; i < count; i++) {
      out.push({
        rank: tier.rank,
        subTier: tier.subTierCount > 0 ? i + 1 : 0,
        entry,
        size: tier.xpPerSubTier,
      });
      entry += tier.xpPerSubTier;
    }
  }
  return out;
}

/** Cumulative RXP of a ladder position. */
function cumulativeOf(state, ladder) {
  const step = steps(ladder).find(
    (s) =>
      s.rank === state.rank &&
      (s.subTier === 0 || s.subTier === (state.subTier || 1)),
  );
  if (!step) throw new Error(`Rank ${state.rank} not on the ladder`);
  return step.entry + Math.max(0, state.rankXp || 0);
}

/** Ladder position holding cumulative RXP `c` (Sultan X has no top). */
function positionOf(c, ladder) {
  const all = steps(ladder);
  for (const step of all) {
    if (step.rank === SULTAN_X || c < step.entry + step.size) {
      return { rank: step.rank, subTier: step.subTier, rankXp: c - step.entry };
    }
  }
  const last = all[all.length - 1];
  return { rank: last.rank, subTier: last.subTier, rankXp: c - last.entry };
}

async function activeSeasonId(db) {
  const season = await db
    .collection('seasons')
    .findOne({ isActive: true }, { projection: { seasonId: 1 } });
  return season?.seasonId ?? 1;
}

/** Active config first, then each config it replaced: `{ from, ladder }`. */
async function ladderHistory(coll, active) {
  const history = [];
  let doc = active;
  while (doc) {
    history.push({ from: doc.createdAt ?? null, ladder: doc.ladder });
    if (!doc.previousActiveId) break;
    doc = await coll.findOne({ _id: doc.previousActiveId });
  }
  return history;
}

/** The ladder a row was last written on. */
function ladderFor(row, history) {
  const at = row.updatedAt ?? row.createdAt;
  if (!at) return history[0].ladder;
  const hit = history.find((h) => !h.from || h.from <= at);
  return (hit ?? history[history.length - 1]).ladder;
}

async function retier(db, history) {
  const states = db.collection(STATES);
  const users = db.collection('users');
  const seasonId = await activeSeasonId(db);
  const cursor = states.find({ [BACKUP]: { $exists: false } });
  for await (const row of cursor) {
    const old = ladderFor(row, history);
    const next = positionOf(cumulativeOf(row, old), LADDER);
    // A higher peak already reached this season stays (lower number = higher rank).
    const peak = Math.min(row.peakRankThisSeason ?? next.rank, next.rank);
    await states.updateOne(
      { _id: row._id, [BACKUP]: { $exists: false } },
      {
        $set: {
          rank: next.rank,
          subTier: next.subTier,
          rankXp: next.rankXp,
          peakRankThisSeason: peak,
          [BACKUP]: {
            rank: row.rank,
            subTier: row.subTier,
            rankXp: row.rankXp,
            peakRankThisSeason: row.peakRankThisSeason,
          },
        },
      },
    );
    if (row.seasonId === seasonId) {
      await users.updateOne({ _id: row.userId }, { $set: { rank: next.rank } });
    }
  }
}

module.exports = {
  async up(db) {
    const coll = db.collection(CONFIGS);
    const active = await coll.findOne({ status: 'active' });
    if (active && active.source === SOURCE) return;
    if (!active) throw new Error('No active rank config to migrate from');

    await retier(db, await ladderHistory(coll, active));

    const [latest] = await coll
      .find({})
      .sort({ version: -1 })
      .limit(1)
      .toArray();
    const now = new Date();
    const { _id, createdAt, updatedAt, ...carried } = active;
    const { insertedId } = await coll.insertOne({
      ...carried,
      version: (latest?.version ?? 0) + 1,
      status: 'inactive',
      source: SOURCE,
      previousActiveId: _id,
      ladder: LADDER,
      demotion: { ...active.demotion, enabled: false },
      decay: { ...active.decay, enabled: false },
      driftDuel: DRIFT_DUEL,
      elimination: ELIMINATION,
      lowRankCushion: LOW_RANK_CUSHION,
      createdAt: now,
      updatedAt: now,
    });
    // One active document at a time (unique partial index on status).
    await coll.updateOne(
      { _id },
      { $set: { status: 'inactive', updatedAt: now } },
    );
    await coll.updateOne(
      { _id: insertedId },
      { $set: { status: 'active', updatedAt: now } },
    );
  },

  async down(db) {
    const coll = db.collection(CONFIGS);
    const gdd = await coll.findOne({ source: SOURCE });
    if (gdd) {
      await coll.updateOne({ _id: gdd._id }, { $set: { status: 'inactive' } });
      if (gdd.previousActiveId) {
        await coll.updateOne(
          { _id: gdd.previousActiveId },
          { $set: { status: 'active', updatedAt: new Date() } },
        );
      }
      await coll.deleteOne({ _id: gdd._id });
    }

    const states = db.collection(STATES);
    const users = db.collection('users');
    const seasonId = await activeSeasonId(db);
    const cursor = states.find({ [BACKUP]: { $exists: true } });
    for await (const row of cursor) {
      const old = row[BACKUP];
      await states.updateOne(
        { _id: row._id },
        {
          $set: {
            rank: old.rank,
            subTier: old.subTier,
            rankXp: old.rankXp,
            peakRankThisSeason: old.peakRankThisSeason,
          },
          $unset: { [BACKUP]: '' },
        },
      );
      if (row.seasonId === seasonId) {
        await users.updateOne(
          { _id: row.userId },
          { $set: { rank: old.rank } },
        );
      }
    }
  },
};
