/**
 * M08 · Player Level (GDD Level Rewards R1, R8, R9; decision A5 2026-10-21).
 * - Users above Level 50 are capped silently: level = 50, totalXp = 122,500
 *   (the L50 total), levelTarget = 122,500, isMaxLevel = true. No clawback of
 *   RC or items, no retroactive level-up RC or items.
 * - Every other user is re-aligned to the 100 × N curve (the legacy curve
 *   came from env and the legacy level table): level = the level the LXP
 *   reaches (never lowered), levelTarget = LXP of the next level. No grants.
 * - Each capped or re-levelled account gets one `admin_audit_log` row (role
 *   SYSTEM) with the old and new values; accounts whose only change is the
 *   new levelTarget / isMaxLevel are counted in one summary row.
 * - Seeds `level_rewards` v1 (the GDD Levels table; Rename Card RNC-001 at
 *   L12, every other item a `<PREFIX>-TBD-L<NN>` placeholder) when the key
 *   has no entry yet. The API seeds the same payload on boot.
 *
 * `up` can run twice (a second run changes nothing). `down` restores each
 * audited user from its row (audit rows stay: the log is append-only; the
 * levelTarget-only changes are not reverted) and
 * deletes the `level_rewards` v1 this migration seeded. Restart the API
 * afterwards (or wait 5 minutes) so the Redis user copies are refreshed.
 */
const TAG = 'm08';
const ROUTE = 'migration 20261024070203-m08PlayerLevelCap';
const CAP = 50;
const STEP = 100;

const cumulative = (level) => (STEP * level * (level - 1)) / 2;
const MAX_TOTAL_LXP = cumulative(CAP);
const levelFor = (xp) => {
  let level = 1;
  while (level < CAP && cumulative(level + 1) <= xp) level++;
  return level;
};
const targetFor = (level) =>
  level >= CAP ? MAX_TOTAL_LXP : cumulative(level + 1);

const PREFIX = {
  post_match_stamp: 'STP',
  drift_trail: 'TRL',
  decals: 'DEC',
  name_frame: 'NFR',
  car: 'CAR',
  player_title: 'TTL',
  number_plate_decoration: 'PDC',
  photo_frame: 'PFR',
  character_emote: 'EMO',
  exhaust_fx: 'EXH',
  rename_card: 'RNC',
  photo: 'PHO',
  engine_sound_pack: 'ENG',
  horn_sound: 'HRN',
  sticker_animated: 'STK',
  companion: 'CMP',
};

// GDD Level Rewards › Levels (FINAL 2026-10-23): rarity, category, milestone.
const GDD_LEVELS = [
  ['common', 'post_match_stamp', 'First social reward'],
  ['common', 'drift_trail', null],
  ['common', 'decals', null],
  ['common', 'name_frame', null],
  ['common', 'car', '★ Set 1 car'],
  ['uncommon', 'player_title', null],
  ['common', 'number_plate_decoration', null],
  ['uncommon', 'photo_frame', null],
  ['uncommon', 'character_emote', null],
  ['rare', 'exhaust_fx', '★ Set 1 flex'],
  ['rare', 'car', 'Set 2 car'],
  ['utility', 'rename_card', null],
  ['uncommon', 'name_frame', null],
  ['uncommon', 'photo', null],
  ['rare', 'drift_trail', '★ Milestone'],
  ['uncommon', 'player_title', null],
  ['uncommon', 'decals', null],
  ['rare', 'photo_frame', null],
  ['uncommon', 'number_plate_decoration', null],
  ['epic', 'engine_sound_pack', '★ Set 2 flex'],
  ['epic', 'car', 'Set 3 car'],
  ['rare', 'name_frame', null],
  ['epic', 'post_match_stamp', null],
  ['rare', 'decals', null],
  ['epic', 'drift_trail', '★ Milestone'],
  ['epic', 'horn_sound', null],
  ['rare', 'number_plate_decoration', null],
  ['rare', 'player_title', null],
  ['rare', 'sticker_animated', null],
  ['epic', 'character_emote', '★ Set 3 flex'],
  ['legendary', 'car', 'Set 4 car'],
  ['epic', 'photo_frame', null],
  ['epic', 'drift_trail', null],
  ['rare', 'player_title', null],
  ['legendary', 'name_frame', '★ Milestone'],
  ['epic', 'number_plate_decoration', null],
  ['rare', 'photo', null],
  ['epic', 'sticker_animated', null],
  ['epic', 'post_match_stamp', null],
  ['legendary', 'character_emote', '★ Set 4 flex'],
  ['epic', 'photo_frame', null],
  ['legendary', 'player_title', null],
  ['legendary', 'number_plate_decoration', null],
  ['epic', 'sticker_animated', null],
  ['royal', 'companion', '★ Royal companion'],
  ['legendary', 'post_match_stamp', null],
  ['epic', 'photo', null],
  ['legendary', 'decals', null],
  ['legendary', 'name_frame', null],
  ['royal', 'car', '★ Grand finale — Set 5 Royal car'],
];
const GDD_ITEM_IDS = { 12: 'RNC-001' };

const LEVEL_REWARDS_V1 = {
  levels: GDD_LEVELS.map(([rarity, category, milestone], i) => {
    const level = i + 1;
    const itemId = GDD_ITEM_IDS[level];
    return {
      level,
      set: Math.floor(i / 10) + 1,
      category,
      rarity,
      milestone: milestone ? milestone.replace(/^★\s*/, '') : null,
      star: milestone ? milestone.startsWith('★') : false,
      anchor: level === 1 || level % 5 === 0,
      item_id:
        itemId ?? `${PREFIX[category]}-TBD-L${String(level).padStart(2, '0')}`,
      placeholder: !itemId,
    };
  }),
};

/** New level fields for one user, or null when nothing changes. */
function nextLevelState(user) {
  const level = user.level ?? 1;
  const totalXp = user.totalXp ?? 0;
  const capped = level > CAP || totalXp > MAX_TOTAL_LXP;
  const xp = Math.min(totalXp, MAX_TOTAL_LXP);
  const nextLevel = capped ? CAP : Math.min(Math.max(level, levelFor(xp)), CAP);
  const next = {
    level: nextLevel,
    totalXp: xp,
    levelTarget: targetFor(nextLevel),
    isMaxLevel: nextLevel >= CAP,
  };
  const same =
    next.level === level &&
    next.totalXp === totalXp &&
    next.levelTarget === user.levelTarget &&
    next.isMaxLevel === (user.isMaxLevel ?? false);
  return same ? null : { capped, next };
}

module.exports = {
  LEVEL_REWARDS_V1,
  nextLevelState,

  async up(db) {
    const now = new Date();
    const config = db.collection('config_entries');
    if ((await config.countDocuments({ key: 'level_rewards' })) === 0) {
      await config.insertOne({
        key: 'level_rewards',
        version: 1,
        status: 'active',
        payload: LEVEL_REWARDS_V1,
        createdBy: null,
        activatedBy: null,
        activatedAt: now,
        retiredAt: null,
        reason: 'M08: GDD Level Rewards table (items TBD except RNC-001 at L12)',
        approvedBy: null,
        approvedAt: null,
        approvalReason: null,
        migration: TAG,
        createdAt: now,
        updatedAt: now,
      });
    }

    const users = db.collection('users');
    const writes = [];
    const audits = [];
    let targetOnly = 0;
    const cursor = users.find(
      {},
      { projection: { level: 1, totalXp: 1, levelTarget: 1, isMaxLevel: 1 } },
    );
    for await (const user of cursor) {
      const change = nextLevelState(user);
      if (!change) continue;
      writes.push({
        updateOne: { filter: { _id: user._id }, update: { $set: change.next } },
      });
      if (
        !change.capped &&
        change.next.level === (user.level ?? 1) &&
        change.next.totalXp === (user.totalXp ?? 0)
      ) {
        targetOnly++;
        continue;
      }
      audits.push({
        actorId: null,
        role: 'SYSTEM',
        source: 'service',
        route: ROUTE,
        method: null,
        target: `user:${String(user._id)}`,
        before: {
          level: user.level ?? null,
          totalXp: user.totalXp ?? null,
          levelTarget: user.levelTarget ?? null,
          isMaxLevel: user.isMaxLevel ?? null,
        },
        after: change.next,
        reason: change.capped
          ? 'M08 A5: capped at Level 50 (no clawback, no retroactive rewards)'
          : 'M08: level re-aligned to the 100 × N LXP curve (no grants)',
        outcome: 'ok',
        error: null,
        params: { migration: TAG, capped: change.capped },
        query: null,
        ip: null,
        at: now,
      });
    }
    if (targetOnly > 0) {
      audits.push({
        actorId: null,
        role: 'SYSTEM',
        source: 'service',
        route: ROUTE,
        method: null,
        target: 'users:levelTarget',
        before: null,
        after: { accounts: targetOnly },
        reason: 'M08: levelTarget set from the 100 × N LXP curve (level unchanged)',
        outcome: 'ok',
        error: null,
        params: { migration: TAG, summary: true },
        query: null,
        ip: null,
        at: now,
      });
    }
    if (writes.length > 0) {
      await users.bulkWrite(writes, { ordered: false });
    }
    if (audits.length > 0) {
      await db.collection('admin_audit_log').insertMany(audits);
    }
  },

  async down(db) {
    await db
      .collection('config_entries')
      .deleteMany({ key: 'level_rewards', migration: TAG, version: 1 });

    const rows = await db
      .collection('admin_audit_log')
      .find({ route: ROUTE, 'params.migration': TAG, 'params.summary': null })
      .sort({ at: 1 })
      .toArray();
    const firstByUser = new Map();
    for (const row of rows) {
      if (!firstByUser.has(row.target)) firstByUser.set(row.target, row);
    }
    const { ObjectId } = require('mongodb');
    const writes = [...firstByUser.values()].map((row) => {
      const before = row.before ?? {};
      const $set = {};
      const $unset = {};
      for (const field of ['level', 'totalXp', 'levelTarget', 'isMaxLevel']) {
        if (before[field] === null || before[field] === undefined) {
          $unset[field] = '';
        } else {
          $set[field] = before[field];
        }
      }
      const update = {};
      if (Object.keys($set).length) update.$set = $set;
      if (Object.keys($unset).length) update.$unset = $unset;
      return {
        updateOne: {
          filter: { _id: new ObjectId(row.target.slice('user:'.length)) },
          update,
        },
      };
    });
    if (writes.length > 0) {
      await db.collection('users').bulkWrite(writes, { ordered: false });
    }
  },
};
