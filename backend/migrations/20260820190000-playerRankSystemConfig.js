/**
 * Removes obsolete xpToRank from player-rank catalog.
 * Seeds ACTIVE rankConfigs with PDF RankXP defaults if missing.
 * Migrates legacy player-rank-system-config docs into rankConfigs if present.
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    const catalog = db.collection('player-rank');
    await catalog.updateMany(
      { xpToRank: { $exists: true } },
      { $unset: { xpToRank: '' } },
    );

    const configs = db.collection('rankConfigs');
    const legacy = db.collection('player-rank-system-config');

    const legacyActive = await legacy.findOne({ status: 'active' });
    if (legacyActive) {
      const { _id, ...rest } = legacyActive;
      const existing = await configs.findOne({ status: 'active' });
      if (!existing) {
        await configs.insertOne({ ...rest, createdAt: new Date(), updatedAt: new Date() });
      }
      await legacy.deleteMany({});
    }

    const active = await configs.findOne({ status: 'active' });
    if (active) return;

    const now = new Date();
    const eliteSingleDriftTiers = [
      { minScore: 8000, xp: 8 },
      { minScore: 5000, xp: 5 },
      { minScore: 2500, xp: 2 },
    ];
    const speedBonusTiers = [
      { minKmh: 160, xp: 5 },
      { minKmh: 130, xp: 3 },
      { minKmh: 100, xp: 1 },
    ];

    await configs.insertOne({
      version: 1,
      status: 'active',
      ladder: [
        { rank: 6, subTierCount: 0, xpPerSubTier: 300 },
        { rank: 5, subTierCount: 3, xpPerSubTier: 200 },
        { rank: 4, subTierCount: 3, xpPerSubTier: 300 },
        { rank: 3, subTierCount: 3, xpPerSubTier: 400 },
        { rank: 2, subTierCount: 3, xpPerSubTier: 500 },
        { rank: 1, subTierCount: 0, xpPerSubTier: 2000 },
      ],
      demotion: {
        softLandingPercent: 0.75,
        salikLandingXp: 250,
        shieldMatches: 1,
      },
      decay: {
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
        winVs1LowerMult: 0.85,
        winVs2PlusLowerMult: 0.7,
        dpDominanceMinRatio: 1.3,
        dpDominanceXp: 8,
        dpEdgeMinRatio: 1.1,
        dpEdgeXp: 5,
        dpMatchedMinRatio: 0.9,
        dpMatchedXp: 0,
        dpBehindMinRatio: 0.7,
        dpBehindXp: -4,
        dpDominatedXp: -8,
        eliteSingleDriftTiers,
        speedBonusTiers,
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
          { place: 6, xp: -8 },
        ],
        lastPlaceXp: -15,
        dpTop25Xp: 8,
        dpTop50Xp: 3,
        dpBottom50Xp: 0,
        dpBottom25Xp: -5,
        eliteSingleDriftTiers,
        speedBonusTiers,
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
      inputCaps: {
        maxDriftScore: 500000,
        maxHighestSingleDriftScore: 50000,
        maxSpeedKmh: 400,
      },
      createdAt: now,
      updatedAt: now,
    });
  },

  async down(db) {
    await db.collection('rankConfigs').deleteMany({
      version: 1,
      status: 'active',
    });
  },
};
