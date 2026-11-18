/**
 * M23 · Battle Pass: the S1 soft-launch test pass (BP Rule 2) keeps BP1's tier
 * shape and BPXP, shows "[TEST REWARD]" placeholders and its claims grant no
 * items (Maulik 2026-11-18; Pass-07e board: chapters "Chapter 1 … 5").
 * Config-driven: `test_rewards` on the pass, so Ashish can change it later.
 *
 * - `battle_passes`: when the active version's S1 lacks `test_rewards: true`
 *   or the placeholder chapter names, a new active version is added with S1's
 *   `test_rewards` / chapter names from
 *   src/modules/battle-pass/data/battle-passes.seed.json (everything else is
 *   copied from the active version, so Live Ops edits stay). The old version
 *   is retired.
 *
 * `up` can run twice (a second run changes nothing). `down` deletes the
 * version it added and re-activates the one it retired. Restart the API
 * afterwards (or wait 5 minutes) so the Redis copy
 * `config:active:battle_passes` is refreshed.
 */
const seed = require('../src/modules/battle-pass/data/battle-passes.seed.json');

const CONFIG = 'config_entries';
const KEY = 'battle_passes';
const TAG = 'm23S1TestRewards';
const PASS = 'S1';

function seedS1() {
  return seed.passes.find((p) => p.id === PASS);
}

/** The payload with S1's test flag / chapter names from the seed, or null when nothing changes. */
function upgrade(payload) {
  const want = seedS1();
  const passes =
    payload && Array.isArray(payload.passes) ? payload.passes : null;
  const i = passes ? passes.findIndex((p) => p && p.id === PASS) : -1;
  if (!want || i < 0) return null;
  const cur = passes[i];
  const names = (chapters) =>
    JSON.stringify((chapters || []).map((c) => c && c.name));
  const sameChapters =
    (cur.chapters || []).length === want.chapters.length &&
    names(cur.chapters) === names(want.chapters);
  if (cur.test_rewards === want.test_rewards && sameChapters) return null;
  const next = structuredClone(payload);
  next.passes[i] = {
    ...next.passes[i],
    test_rewards: want.test_rewards,
    chapters:
      (cur.chapters || []).length === want.chapters.length
        ? cur.chapters.map((c, k) => ({
            ...c,
            name: structuredClone(want.chapters[k].name),
          }))
        : structuredClone(want.chapters),
  };
  return next;
}

module.exports = {
  upgrade,

  async up(db) {
    const config = db.collection(CONFIG);
    const active = await config.findOne({ key: KEY, status: 'active' });
    const next = upgrade(active?.payload);
    if (!active || !next) return;
    const [latest] = await config
      .find({ key: KEY })
      .sort({ version: -1 })
      .limit(1)
      .toArray();
    const version = latest.version + 1;
    const now = new Date();
    await config.insertOne({
      key: KEY,
      version,
      status: 'draft',
      payload: next,
      createdBy: null,
      activatedBy: null,
      activatedAt: null,
      retiredAt: null,
      reason:
        'M23: S1 test pass shows [TEST REWARD] placeholders and claims grant no items (Maulik 2026-11-18, Pass-07e)',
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
      { key: KEY, version },
      { $set: { status: 'active', activatedAt: now, updatedAt: now } },
    );
  },

  async down(db) {
    const config = db.collection(CONFIG);
    const added = await config.findOne({ key: KEY, migration: TAG });
    if (!added) return;
    await config.deleteOne({ _id: added._id });
    if (added.status === 'active' && added.previousVersion) {
      const now = new Date();
      await config.updateOne(
        { key: KEY, version: added.previousVersion },
        { $set: { status: 'active', retiredAt: null, updatedAt: now } },
      );
    }
  },
};
