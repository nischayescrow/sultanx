/**
 * MF13 · Cosmetics cut (GDD 2026-11-16: Post-Match Stamps, Character Emotes
 * and Companions removed; Ashish answers 2026-11-16).
 * - `level_rewards`: when the active version still names a removed category
 *   (stamp / emote / companion), a new active version replaces those rows
 *   with the current GDD row: L1 / 23 / 30 / 39 / 40 / 46 Decals, L9 Sticker,
 *   L45 Royal Drift Trail. Their item becomes the new category's placeholder
 *   (`DEC-TBD-L01` …); every other row (admin-set items) is kept. Skipped when
 *   nothing names a removed category. (The API already reads older versions
 *   this way, so the key keeps working before this runs.)
 * - `player-inventory`: Starter Stickers (Chat #13) for every account that
 *   owns no sticker yet: STK-S01…S12 owned, S01–S05 in the 5 slots. The API
 *   grants the same at sign-up and on the first sticker-loadout read.
 *
 * `up` can run twice (a second run changes nothing). `down` deletes the
 * level_rewards version it added and re-activates the one it retired; the
 * sticker grant stays (Starter Stickers are owned by everyone per the GDD).
 * Restart the API afterwards (or wait 5 minutes) so the Redis copies
 * `config:active:level_rewards` / `playerInventoryData:user:mongo:*` refresh.
 */
const CONFIG = 'config_entries';
const TAG = 'mf13';

const REMOVED = new Set(['post_match_stamp', 'character_emote', 'companion']);

const PREFIX = { decals: 'DEC', sticker_animated: 'STK', drift_trail: 'TRL' };

/** GDD Level Rewards › Levels (reviewed 2026-11-13) for the changed levels. */
const NEW_ROWS = {
  1: { category: 'decals', rarity: 'common', milestone: 'First social reward', star: false },
  9: { category: 'sticker_animated', rarity: 'uncommon', milestone: null, star: false },
  23: { category: 'decals', rarity: 'epic', milestone: null, star: false },
  30: { category: 'decals', rarity: 'epic', milestone: 'Set 3 flex', star: true },
  39: { category: 'decals', rarity: 'epic', milestone: null, star: false },
  40: { category: 'decals', rarity: 'legendary', milestone: 'Set 4 flex', star: true },
  45: {
    category: 'drift_trail',
    rarity: 'royal',
    milestone: 'Royal Drift Trail (level-exclusive)',
    star: true,
  },
  46: { category: 'decals', rarity: 'legendary', milestone: null, star: false },
};

const STARTER_STICKERS = Array.from(
  { length: 12 },
  (_, i) => `STK-S${String(i + 1).padStart(2, '0')}`,
);
const STARTER_EQUIPPED = STARTER_STICKERS.slice(0, 5);
const NO_STICKERS = {
  $or: [
    { stickerCodes: { $exists: false } },
    { stickerCodes: { $size: 0 } },
  ],
};

/** The upgraded payload, or null when no row names a removed category. */
function upgradeLevelRewards(payload) {
  if (!payload || !Array.isArray(payload.levels)) return null;
  let changed = false;
  const levels = payload.levels.map((row, i) => {
    if (!row || !REMOVED.has(row.category)) return row;
    const level = i + 1;
    const gdd = NEW_ROWS[level];
    if (!gdd) return row;
    changed = true;
    return {
      ...row,
      ...gdd,
      anchor: level === 1 || level % 5 === 0,
      item_id: `${PREFIX[gdd.category]}-TBD-L${String(level).padStart(2, '0')}`,
      placeholder: true,
    };
  });
  return changed ? { ...payload, levels } : null;
}

module.exports = {
  upgradeLevelRewards,
  STARTER_STICKERS,
  STARTER_EQUIPPED,

  async up(db) {
    const config = db.collection(CONFIG);
    const active = await config.findOne({ key: 'level_rewards', status: 'active' });
    const next = upgradeLevelRewards(active?.payload);
    if (active && next) {
      const [latest] = await config
        .find({ key: 'level_rewards' })
        .sort({ version: -1 })
        .limit(1)
        .toArray();
      const version = latest.version + 1;
      const now = new Date();
      await config.insertOne({
        key: 'level_rewards',
        version,
        status: 'draft',
        payload: next,
        createdBy: null,
        activatedBy: null,
        activatedAt: null,
        retiredAt: null,
        reason:
          'MF13: stamps / emotes / companion cut (GDD 2026-11-16): L1/23/30/39/40/46 Decals, L9 Sticker, L45 Royal Drift Trail',
        approvedBy: null,
        approvedAt: null,
        approvalReason: null,
        migration: TAG,
        previousVersion: active.version,
        createdAt: now,
        updatedAt: now,
      });
      // At most one active version per key (unique partial index).
      await config.updateOne(
        { _id: active._id },
        { $set: { status: 'retired', retiredAt: now, updatedAt: now } },
      );
      await config.updateOne(
        { key: 'level_rewards', version },
        { $set: { status: 'active', activatedAt: now, updatedAt: now } },
      );
    }

    await db.collection('player-inventory').updateMany(NO_STICKERS, {
      $set: {
        stickerCodes: [...STARTER_STICKERS],
        stickerSlots: [...STARTER_EQUIPPED],
      },
    });
  },

  async down(db) {
    const config = db.collection(CONFIG);
    const added = await config.findOne({ key: 'level_rewards', migration: TAG });
    if (!added) return;
    await config.deleteOne({ _id: added._id });
    if (added.status === 'active' && added.previousVersion) {
      const now = new Date();
      await config.updateOne(
        { key: 'level_rewards', version: added.previousVersion },
        { $set: { status: 'active', retiredAt: null, updatedAt: now } },
      );
    }
  },
};
