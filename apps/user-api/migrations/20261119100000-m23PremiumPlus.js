/**
 * M23 round 9 · Battle Pass Premium Plus (Ashish 2026-11-19; Battle Pass S1
 * Rules #5a, #5b, #23): Premium + 10 tiers at once for 1,450 RG, a live-ops
 * price and tier count on each pass.
 *
 * - `battle_passes`: when a pass in the active version has no
 *   `prices.premium_plus`, a new active version is added with the seed's
 *   value (src/modules/battle-pass/data/battle-passes.seed.json: 1,450 RG,
 *   10 tiers) on those passes; everything else is copied from the active
 *   version, so Live Ops edits stay. The old version is retired.
 *
 * `up` can run twice (a second run changes nothing). `down` deletes the
 * version it added and re-activates the one it retired. Restart the API
 * afterwards (or wait 5 minutes) so the Redis copy
 * `config:active:battle_passes` is refreshed.
 */
const seed = require('../src/modules/battle-pass/data/battle-passes.seed.json');

const CONFIG = 'config_entries';
const KEY = 'battle_passes';
const TAG = 'm23PremiumPlus';

function seedPlus(id) {
  const p =
    seed.passes.find((x) => x.id === id) ||
    seed.passes.find((x) => x.prices && x.prices.premium_plus);
  return structuredClone(p.prices.premium_plus);
}

/** The payload with `premium_plus` on every pass that lacks it, or null when nothing changes. */
function upgrade(payload) {
  const passes =
    payload && Array.isArray(payload.passes) ? payload.passes : null;
  if (!passes) return null;
  const missing = passes
    .map((p, i) => (p && p.prices && !p.prices.premium_plus ? i : -1))
    .filter((i) => i >= 0);
  if (missing.length === 0) return null;
  const next = structuredClone(payload);
  for (const i of missing) {
    next.passes[i].prices = {
      ...next.passes[i].prices,
      premium_plus: seedPlus(next.passes[i].id),
    };
  }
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
        'M23: Battle Pass Premium Plus, 1,450 RG = Premium + 10 tiers (Ashish 2026-11-19, Rules #5a/#5b/#23)',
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
