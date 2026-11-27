/**
 * BF30 · Battle Pass = 30 tiers per pass (GDD 2026-11-27, Bilkesh OK; Maulik
 * §80; Battle Pass Rules #3 / 5a / 5b / 8 / 18 / 20–22):
 *
 * - 30 tiers × 170 BPXP = 5,100; 5 chapters of 6 tiers;
 * - Premium Plus = Premium + 5 tiers for 1,250 RG (offered up to T25);
 * - catch-up 1 tier 60 · 5 tiers 275 · the rest 50 per tier capped at 1,500;
 *   no 10-tier pack;
 * - BP1 Desert Crown / BP2 Night Falcon re-laid to 30 tiers (the cut items are
 *   reserves, Open Items #6); S1 "Sandstorm Trial" gets its own items (S1 Test
 *   Pass Tiers: placeholder ids S1-<tier>F / P, RNC-001 on free T16).
 *
 * Only the `battle_passes` config key changes: a new active version is added
 * from src/modules/battle-pass/data/battle-passes.seed.json (tiers, chapters,
 * placeholders, test flag, catch-up and Premium Plus prices, `tier_bpxp`).
 * Each pass keeps its other fields (name, theme, month, mission board,
 * Premium price), so Live Ops edits stay; the old S1 test pass also takes the
 * seed's name and theme. No catalog rows are written (§78.3: new items go
 * through the live catalog, M26c). A pass the seed has no 30-tier layout for
 * stops the migration with a message (re-lay it in ADM-40 first).
 *
 * `up` can run twice (a second run changes nothing). `down` deletes the
 * version it added and re-activates the one it retired. Restart the API
 * afterwards (or wait 5 minutes) so the Redis copy
 * `config:active:battle_passes` is refreshed.
 */
const seed = require('../src/modules/battle-pass/data/battle-passes.seed.json');

const CONFIG = 'config_entries';
const KEY = 'battle_passes';
const TAG = 'bf30BattlePass30Tiers';
const TIERS = 30;

function isCurrent(payload) {
  return (
    payload.tier_bpxp === seed.tier_bpxp &&
    payload.passes.every(
      (p) =>
        p &&
        Array.isArray(p.tiers) &&
        p.tiers.length === TIERS &&
        p.prices &&
        p.prices.catch_up &&
        !('ten_rg' in p.prices.catch_up),
    )
  );
}

/** The payload re-laid to 30 tiers from the seed, or null when it already is. */
function upgrade(payload) {
  const passes =
    payload && Array.isArray(payload.passes) ? payload.passes : null;
  if (!passes || isCurrent(payload)) return null;
  const next = structuredClone(payload);
  next.tier_bpxp = seed.tier_bpxp;
  next.passes = passes.map((cur) => {
    const want = seed.passes.find((p) => p.id === cur.id);
    if (!want) {
      throw new Error(
        `${TAG}: pass ${cur.id} has no 30-tier layout in the seed; re-lay it in ADM-40 first`,
      );
    }
    const out = {
      ...structuredClone(cur),
      test_rewards: want.test_rewards,
      chapters: structuredClone(want.chapters),
      placeholders: structuredClone(want.placeholders || {}),
      tiers: structuredClone(want.tiers),
      prices: {
        ...structuredClone(cur.prices),
        catch_up: structuredClone(want.prices.catch_up),
        premium_plus: structuredClone(want.prices.premium_plus),
      },
    };
    if (cur.test_rewards) {
      // The old S1 test pass ("[PASS NAME]", test_pass) is now Sandstorm Trial.
      out.name = structuredClone(want.name);
      out.theme = want.theme;
    }
    return out;
  });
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
        'BF30: Battle Pass 30 tiers × 170 BPXP; Premium Plus 1,250 = Premium + 5 tiers; catch-up 60 / 275 / rest 50 capped at 1,500, no 10-tier pack; BP1 / BP2 re-laid; S1 Sandstorm Trial (GDD 2026-11-27, Bilkesh OK)',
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
