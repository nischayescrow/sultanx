/**
 * Seeds temporary active seasonId=1 for RankXP testing.
 * Idempotent: inserts only if missing; deactivates other active seasons.
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    const seasons = db.collection('seasons');
    const now = new Date();
    const endDate = new Date('2099-12-31T23:59:59.000Z');

    const existing = await seasons.findOne({ seasonId: 1 });
    if (!existing) {
      await seasons.insertOne({
        seasonId: 1,
        name: {
          en: 'Season I (Temp)',
          ar: 'الموسم الأول (مؤقت)',
        },
        startDate: now,
        endDate,
        timezone: 'Asia/Riyadh',
        weekDurationDays: 7,
        totalWeeks: 8,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    } else if (!existing.isActive) {
      await seasons.updateOne(
        { seasonId: 1 },
        { $set: { isActive: true, updatedAt: now } },
      );
    }

    await seasons.updateMany(
      { isActive: true, seasonId: { $ne: 1 } },
      { $set: { isActive: false, updatedAt: now } },
    );
  },

  async down(db) {
    const seasons = db.collection('seasons');
    await seasons.deleteOne({
      seasonId: 1,
      'name.en': 'Season I (Temp)',
    });
  },
};
