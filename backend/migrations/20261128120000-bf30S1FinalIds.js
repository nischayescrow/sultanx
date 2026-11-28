/**
 * BF30 · S1 "Sandstorm Trial" placeholders → final item ids (Battle Pass ›
 * S1 Test Pass Tiers, final ids assigned 2026-11-28; Maulik §81.2 / §91).
 *
 * Every `S1-<tier><F|P>` slot of the S1 pass becomes its permanent catalog id
 * (src/modules/battle-pass/data/bf30-s1-final-ids.json, e.g. S1-01P →
 * CAR-034; RNC-001 on free T16 stays) and the pass's `placeholders` list is
 * emptied, so the §81 guard lets the pass go live. Nothing else changes (BP1,
 * BP2, prices, names, Live Ops edits).
 *
 * Order: the 58 catalog rows (49 items + the CAR-034 / CAR-035 kits) land in
 * the GDD seed `catalog.items.json` first (tools/m15_catalog/build_catalog.py,
 * §91.1). Until every final id is in that catalog, `up` stops with a message
 * and writes nothing (the config would not validate). Then run
 * 20261128120100-bf30S1GrantRewrite for the dev grants already made under the
 * placeholder ids.
 *
 * `up` can run twice (a second run changes nothing; a config without S1
 * placeholders is left alone). `down` deletes the version it added and
 * re-activates the one it retired. Restart the API afterwards (or wait 5
 * minutes) so the Redis copy `config:active:battle_passes` is refreshed.
 */
const FINAL_IDS = require('../src/modules/battle-pass/data/bf30-s1-final-ids.json');
const catalog = require('../src/modules/catalog/data/catalog.items.json');

const CONFIG = 'config_entries';
const KEY = 'battle_passes';
const TAG = 'bf30S1FinalIds';
const PASS = 'S1';
const PLACEHOLDER = /^S1-\d{2}[FP]$/;

const SEED_CODES = new Set(catalog.items.map((item) => item.code));
const inSeedCatalog = (code) => SEED_CODES.has(code);

/** The final ids not in the catalog yet (empty when the rows have landed). */
function missingFinalIds(hasItem = inSeedCatalog) {
  return Object.values(FINAL_IDS).filter((code) => !hasItem(code));
}

/**
 * The payload with S1 on its final ids, or null when there is nothing to map
 * (no S1 pass, or no placeholder left on its tiers). Throws, writing nothing,
 * when a final id is not in the catalog or a placeholder has no final id.
 */
function upgrade(payload, hasItem = inSeedCatalog) {
  const passes =
    payload && Array.isArray(payload.passes) ? payload.passes : null;
  const s1 = passes ? passes.find((p) => p && p.id === PASS) : null;
  if (!s1 || !Array.isArray(s1.tiers)) return null;
  const used = s1.tiers.flatMap((t) =>
    [t.free, t.premium].filter(
      (c) => typeof c === 'string' && PLACEHOLDER.test(c),
    ),
  );
  if (!used.length) return null;
  const unmapped = used.filter((c) => !FINAL_IDS[c]);
  if (unmapped.length) {
    throw new Error(
      `${TAG}: no final id for ${unmapped.join(', ')} (bf30-s1-final-ids.json)`,
    );
  }
  const missing = [...new Set(used.map((c) => FINAL_IDS[c]))].filter(
    (code) => !hasItem(code),
  );
  if (missing.length) {
    throw new Error(
      `${TAG}: ${missing.length} final id(s) not in the catalog yet (${missing.join(', ')}); add the S1 rows to catalog.items.json first (build_catalog.py, §91.1)`,
    );
  }
  const next = structuredClone(payload);
  const pass = next.passes.find((p) => p && p.id === PASS);
  const map = (c) => (typeof c === 'string' && FINAL_IDS[c]) || c;
  pass.tiers = pass.tiers.map((t) => ({
    ...t,
    free: map(t.free),
    premium: map(t.premium),
  }));
  pass.placeholders = Object.fromEntries(
    Object.entries(pass.placeholders || {}).filter(([c]) => !FINAL_IDS[c]),
  );
  return next;
}

module.exports = {
  FINAL_IDS,
  missingFinalIds,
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
        'BF30: S1 Sandstorm Trial placeholders S1-<tier><F|P> → final item ids (S1 Test Pass Tiers, 2026-11-28; Maulik §81.2 / §91)',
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
