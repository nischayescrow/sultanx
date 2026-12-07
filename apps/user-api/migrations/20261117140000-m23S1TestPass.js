/**
 * M23 · Battle Pass: S1 is the soft-launch test pass (BP Rule 2; Pass-Master
 * board META s1: name "[PASS NAME]", kicker "Season 1 · Test pass"). Its name
 * and theme are placeholders until the GDD names it; it must not reuse BP1's
 * "Desert Crown" (BP1 is the January pass).
 *
 * - `battle_passes`: when the active version's S1 still carries the old BP1
 *   name or theme, a new active version is added with S1's name / theme from
 *   src/modules/battle-pass/data/battle-passes.seed.json (everything else is
 *   copied from the active version, so Live Ops edits stay). The old version is
 *   retired.
 *
 * `up` can run twice (a second run changes nothing). `down` deletes the
 * version it added and re-activates the one it retired. Restart the API
 * afterwards (or wait 5 minutes) so the Redis copy
 * `config:active:battle_passes` is refreshed.
 */
const seed = require('../src/modules/battle-pass/data/battle-passes.seed.json');

const CONFIG = 'config_entries';
const KEY = 'battle_passes';
const TAG = 'm23S1TestPass';
const PASS = 'S1';

function seedS1() {
  return seed.passes.find((p) => p.id === PASS);
}

/** The payload with S1's name / theme from the seed, or null when nothing changes. */
function upgrade(payload) {
  const want = seedS1();
  const passes =
    payload && Array.isArray(payload.passes) ? payload.passes : null;
  const i = passes ? passes.findIndex((p) => p && p.id === PASS) : -1;
  if (!want || i < 0) return null;
  const cur = passes[i];
  const sameName = JSON.stringify(cur.name) === JSON.stringify(want.name);
  if (sameName && cur.theme === want.theme) return null;
  const next = structuredClone(payload);
  next.passes[i] = {
    ...next.passes[i],
    name: structuredClone(want.name),
    theme: want.theme,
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
        'M23: S1 is the soft-launch test pass: placeholder name "[PASS NAME]", theme test_pass (Pass-Master META s1)',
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
