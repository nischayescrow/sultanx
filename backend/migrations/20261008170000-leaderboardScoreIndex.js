/**
 * Top-100 reads sort eligible boards by period Rank XP before joining users.
 * Backfill eligibility and previous-position baselines, then swap the score indexes.
 */
const COLLECTION = 'leaderboard';
const USERS = 'users';
const BLOCKED = 0;
const ADMIN = 1;

const NEW_INDEXES = [
  {
    name: 'leaderboard_mode_eligible_daily',
    key: { gameMode: 1, eligible: 1, dailyRankXp: -1, _id: 1 },
  },
  {
    name: 'leaderboard_mode_eligible_weekly',
    key: { gameMode: 1, eligible: 1, weeklyRankXp: -1, _id: 1 },
  },
  {
    name: 'leaderboard_mode_eligible_season',
    key: { gameMode: 1, eligible: 1, seasonRankXp: -1, _id: 1 },
  },
];

const OLD_INDEXES = [
  'gameMode_1_dailyRankXp_-1__id_1',
  'gameMode_1_weeklyRankXp_-1__id_1',
  'gameMode_1_seasonRankXp_-1__id_1',
];

const PREVIOUS_FIELDS = {
  prevGlobalDailyPosition: 0,
  prevFriendsDailyPosition: 0,
  prevGlobalWeeklyPosition: 0,
  prevFriendsWeeklyPosition: 0,
  prevGlobalSeasonPosition: 0,
  prevFriendsSeasonPosition: 0,
};

async function dropIfPresent(coll, name) {
  const indexes = await coll.indexes();
  if (indexes.some((idx) => idx.name === name)) {
    await coll.dropIndex(name);
  }
}

module.exports = {
  async up(db) {
    const coll = db.collection(COLLECTION);
    const users = db.collection(USERS);

    await coll.updateMany(
      {},
      {
        $set: {
          eligible: true,
          ...PREVIOUS_FIELDS,
        },
      },
    );

    const hidden = await users
      .find(
        { $or: [{ accStatus: BLOCKED }, { role: ADMIN }] },
        { projection: { _id: 1 } },
      )
      .toArray();
    const hiddenIds = hidden.map((doc) => doc._id);
    if (hiddenIds.length) {
      await coll.updateMany(
        { userId: { $in: hiddenIds } },
        { $set: { eligible: false } },
      );
    }

    for (const index of NEW_INDEXES) {
      const indexes = await coll.indexes();
      if (!indexes.some((idx) => idx.name === index.name)) {
        await coll.createIndex(index.key, {
          name: index.name,
          partialFilterExpression: { eligible: true },
        });
      }
    }

    for (const name of OLD_INDEXES) {
      await dropIfPresent(coll, name);
    }
  },

  async down(db) {
    const coll = db.collection(COLLECTION);

    for (const index of [
      { name: 'gameMode_1_dailyRankXp_-1__id_1', key: { gameMode: 1, dailyRankXp: -1, _id: 1 } },
      { name: 'gameMode_1_weeklyRankXp_-1__id_1', key: { gameMode: 1, weeklyRankXp: -1, _id: 1 } },
      { name: 'gameMode_1_seasonRankXp_-1__id_1', key: { gameMode: 1, seasonRankXp: -1, _id: 1 } },
    ]) {
      const indexes = await coll.indexes();
      if (!indexes.some((idx) => idx.name === index.name)) {
        await coll.createIndex(index.key, { name: index.name });
      }
    }

    for (const index of NEW_INDEXES) {
      await dropIfPresent(coll, index.name);
    }
  },
};
