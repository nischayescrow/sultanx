/**
 * Normalize scoreboard labels.level to plain "Level" / "المستوى"
 * (no {level} placeholder — Unity uses scoreBoard.level for the number).
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    await db.collection('scoreConfigs').updateMany(
      {},
      {
        $set: {
          'labels.level': { en: 'Level', ar: 'المستوى' },
          updatedAt: new Date(),
        },
      },
    );
  },

  async down(db) {
    await db.collection('scoreConfigs').updateMany(
      {},
      {
        $set: {
          'labels.level': { en: 'Level {level}', ar: 'المستوى {level}' },
          updatedAt: new Date(),
        },
      },
    );
  },
};
