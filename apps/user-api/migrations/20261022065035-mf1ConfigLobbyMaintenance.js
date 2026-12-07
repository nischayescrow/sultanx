/**
 * MF1 · new active `config_entries` versions for two keys (admin decisions
 * 2026-10-22):
 * - `lobby`: the bot-fill wait is per mode. The global `bot_fill_wait_s`
 *   moves into Drift Duel, Elimination, Royal Chase, DHC Mini and DHC Long,
 *   and `queue_timeout_s` is removed (the queue never times out, LC-R1).
 * - `maintenance`: `banner_lead_s` = null (banner from the moment a window is
 *   scheduled, as before) until Live Ops sets a lead time.
 *
 * `ar` becoming optional (maintenance, lobby, prosperity) needs no data
 * change: stored Arabic text stays valid. Prosperity's editor change is code.
 *
 * A key with no entry yet is left alone: the API seeds it from the registry
 * defaults on boot. A key already at the target shape is skipped, so `up`
 * can run twice. `down` deletes the version this migration added and
 * re-activates the one it retired. Restart the API afterwards (or wait 5
 * minutes) so the Redis copy `config:active:<key>` is refreshed.
 */
const COLLECTION = 'config_entries';
const TAG = 'mf1';

/** LC per-mode sheet default, used when the old payload had no value. */
const BOT_FILL_WAIT_S = 30;
const BOT_FILL_MODES = [
  'drift_duel',
  'elimination',
  'royal_chase',
  'dhc_mini',
  'dhc_long',
];

function perModeLobby(payload) {
  const { bot_fill_wait_s: wait, ...rest } = payload;
  const fill = typeof wait === 'number' ? wait : BOT_FILL_WAIT_S;
  const modes = { ...rest.modes };
  for (const code of Object.keys(modes)) {
    const { queue_timeout_s: _drop, ...mode } = modes[code];
    modes[code] = BOT_FILL_MODES.includes(code)
      ? { ...mode, bot_fill_wait_s: mode.bot_fill_wait_s ?? fill }
      : mode;
  }
  return { ...rest, modes };
}

const TARGETS = [
  {
    key: 'lobby',
    reason: 'MF1: bot-fill wait per mode; queue_timeout_s removed',
    isDone: (payload) =>
      !('bot_fill_wait_s' in payload) &&
      BOT_FILL_MODES.every(
        (code) =>
          payload.modes?.[code] &&
          !('queue_timeout_s' in payload.modes[code]) &&
          typeof payload.modes[code].bot_fill_wait_s === 'number',
      ),
    next: perModeLobby,
  },
  {
    key: 'maintenance',
    reason: 'MF1: maintenance banner lead time (null = from scheduling)',
    isDone: (payload) => 'banner_lead_s' in payload,
    next: (payload) => ({ banner_lead_s: null, ...payload }),
  },
];

module.exports = {
  async up(db) {
    const coll = db.collection(COLLECTION);
    for (const target of TARGETS) {
      const active = await coll.findOne({ key: target.key, status: 'active' });
      if (!active || !active.payload || target.isDone(active.payload)) continue;

      const [latest] = await coll
        .find({ key: target.key })
        .sort({ version: -1 })
        .limit(1)
        .toArray();
      const now = new Date();
      const version = latest.version + 1;
      await coll.insertOne({
        key: target.key,
        version,
        status: 'draft',
        payload: target.next(active.payload),
        createdBy: null,
        activatedBy: null,
        activatedAt: null,
        retiredAt: null,
        reason: target.reason,
        approvedBy: null,
        approvedAt: null,
        approvalReason: null,
        migration: TAG,
        previousVersion: active.version,
        createdAt: now,
        updatedAt: now,
      });
      // At most one active version per key (unique partial index).
      await coll.updateOne(
        { _id: active._id },
        { $set: { status: 'retired', retiredAt: now, updatedAt: now } },
      );
      await coll.updateOne(
        { key: target.key, version },
        { $set: { status: 'active', activatedAt: now, updatedAt: now } },
      );
    }
  },

  async down(db) {
    const coll = db.collection(COLLECTION);
    for (const target of TARGETS) {
      const added = await coll.findOne({ key: target.key, migration: TAG });
      if (!added) continue;
      await coll.deleteOne({ _id: added._id });
      if (added.status === 'active' && added.previousVersion) {
        await coll.updateOne(
          { key: target.key, version: added.previousVersion },
          {
            $set: { status: 'active', retiredAt: null, updatedAt: new Date() },
          },
        );
      }
    }
  },
};
