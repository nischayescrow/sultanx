/**
 * Activates a new `rankConfigs` version with the Rank_Algorithm (GDD) values:
 * ladder 300/500/750/1,000/1,250/5,000; DP dominance +10, edge +6; single-drift
 * tiers 2,000/1,200/600; Elimination 5 places (30/20/12/4/0); demotion and
 * decay off; Salik/Saqr low-rank cushion; loss-vs-higher placeholders ×1.0
 * (P1 plan gap G-02). Other fields (e.g. inputCaps) carry over from the
 * previous active version. Restart the API afterwards so the Redis copy of
 * the active config is refreshed.
 *
 * Do not run on a live season before the P1 plan question Q-2 (existing rank
 * states on the old ladder) is answered.
 */
const COLLECTION = 'rankConfigs';
const SOURCE = 'gdd-rank-algorithm';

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

// PlayerRankNo: SALIK 6, SAQR 5, FURSAN 4, AMEER 3, MALIK 2, SULTAN_X 1.
const GDD = {
  ladder: [
    { rank: 6, subTierCount: 0, xpPerSubTier: 300 },
    { rank: 5, subTierCount: 3, xpPerSubTier: 500 },
    { rank: 4, subTierCount: 3, xpPerSubTier: 750 },
    { rank: 3, subTierCount: 3, xpPerSubTier: 1000 },
    { rank: 2, subTierCount: 3, xpPerSubTier: 1250 },
    { rank: 1, subTierCount: 0, xpPerSubTier: 5000 },
  ],
  demotion: {
    enabled: false,
    softLandingPercent: 0.75,
    salikLandingXp: 250,
    shieldMatches: 1,
  },
  decay: {
    enabled: false,
    graceDays: 7,
    xpPerDay: 20,
    floorXp: 0,
    appliesToRank: 1,
  },
  driftDuel: {
    winBaseXp: 25,
    lossBaseXp: -15,
    drawBaseXp: 5,
    winVs2PlusHigherMult: 1.4,
    winVs1HigherMult: 1.2,
    sameRankMult: 1.0,
    lossVs1LowerMult: 1.2,
    lossVs2PlusLowerMult: 1.4,
    lossVs1HigherMult: 1.0,
    lossVs2PlusHigherMult: 1.0,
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
  },
  elimination: {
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
  },
  lowRankCushion: { ranks: [6, 5], duelLossBaseXp: -8 },
};

const DEFAULT_INPUT_CAPS = {
  maxDriftScore: 500000,
  maxHighestSingleDriftScore: 50000,
  maxSpeedKmh: 400,
};

module.exports = {
  async up(db) {
    const coll = db.collection(COLLECTION);
    const active = await coll.findOne({ status: 'active' });
    if (active && active.source === SOURCE) return;

    const [latest] = await coll
      .find({})
      .sort({ version: -1 })
      .limit(1)
      .toArray();
    const now = new Date();
    const doc = {
      version: (latest?.version ?? 0) + 1,
      status: 'inactive',
      source: SOURCE,
      previousActiveId: active?._id ?? null,
      ladder: GDD.ladder,
      demotion: GDD.demotion,
      decay: GDD.decay,
      driftDuel: { ...(active?.driftDuel ?? {}), ...GDD.driftDuel },
      elimination: { ...(active?.elimination ?? {}), ...GDD.elimination },
      inputCaps: active?.inputCaps ?? DEFAULT_INPUT_CAPS,
      lowRankCushion: GDD.lowRankCushion,
      createdAt: now,
      updatedAt: now,
    };
    delete doc.elimination.dpPositionXpByRank;

    const { insertedId } = await coll.insertOne(doc);
    // One active document at a time (unique partial index on status).
    if (active) {
      await coll.updateOne(
        { _id: active._id },
        { $set: { status: 'inactive', updatedAt: now } },
      );
    }
    await coll.updateOne(
      { _id: insertedId },
      { $set: { status: 'active', updatedAt: now } },
    );
  },

  async down(db) {
    const coll = db.collection(COLLECTION);
    const gdd = await coll.findOne({ source: SOURCE });
    if (!gdd) return;

    await coll.updateOne({ _id: gdd._id }, { $set: { status: 'inactive' } });
    if (gdd.previousActiveId) {
      await coll.updateOne(
        { _id: gdd.previousActiveId },
        { $set: { status: 'active', updatedAt: new Date() } },
      );
    }
    await coll.deleteOne({ _id: gdd._id });
  },
};
