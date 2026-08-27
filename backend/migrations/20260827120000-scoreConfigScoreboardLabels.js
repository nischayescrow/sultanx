/**
 * Backfill admin-editable localized scoreboard labels on all scoreConfigs.
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    const labels = {
      drift_score: { en: 'Drift Point', ar: 'نقطة الدريفت' },
      longest_drift_sec: { en: 'Longest Drift', ar: 'أطول دريفت' },
      peak_speed: { en: 'Peak Drift Speed', ar: 'أعلى سرعة دريفت' },
      play_time_sec: { en: 'Play Time', ar: 'وقت اللعب' },
      match_result: { en: 'Match Result', ar: 'نتيجة المباراة' },
      win_streak: { en: 'Win Streak', ar: 'سلسلة الفوز' },
      first_match_of_day: {
        en: 'First Match Of The Day',
        ar: 'أول مباراة في اليوم',
      },
      challenge_rewards: { en: 'Challenge Rewards', ar: 'مكافآت التحدي' },
      total_xp: { en: 'TOTAL XP', ar: 'إجمالي نقاط الخبرة' },
      coins: { en: 'YOU EARNED', ar: 'لقد حصلت على' },
      level_progress: { en: 'LEVEL PROGRESS', ar: 'تقدم المستوى' },
      level: { en: 'Level', ar: 'المستوى' },
      reward_title: { en: 'REWARDS', ar: 'المكافآت' },
    };

    await db
      .collection('scoreConfigs')
      .updateMany(
        { labels: { $exists: false } },
        { $set: { labels, updatedAt: new Date() } },
      );
  },

  async down(db) {
    await db
      .collection('scoreConfigs')
      .updateMany(
        {},
        { $unset: { labels: '' }, $set: { updatedAt: new Date() } },
      );
  },
};
