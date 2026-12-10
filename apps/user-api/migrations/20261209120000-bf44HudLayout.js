/**
 * BF44 · GDD 2026-12-09 (Settings › Rules #2 / #9 + HUD Layout sheet; UI
 * Screen List SET-05 / SET-06): the HUD Layout editor replaces the old SET-05
 * drift button left / right choice (MIRROR = the left-handed layout).
 *
 * On every `gameSetting` doc:
 * 1. A left-handed Captain (`controls.driftButtonSide: 'left'`) with no saved
 *    layout gets the designed layout mirrored once (every item with a default
 *    spot, size and opacity 100 %), tagged `bf44.mirrored`. A saved layout is
 *    kept as it is (the Captain's choice).
 * 2. `controls.driftButtonSide` is removed everywhere; its old value is kept in
 *    `bf44.driftButtonSide` so `down` can put it back.
 *
 * The default spots come from src/modules/settings/data/hud-layout.json
 * (canvas 7 HudLayout-Master). The steering wheel has no default yet
 * (Ashish §78), so a mirrored layout leaves it out: it falls back to its
 * default on the client.
 *
 * `up` can run twice (a second run changes nothing). Each mirrored write is
 * guarded against a layout saved in between.
 *
 * Afterwards drop the cached settings docs
 * (scripts/bf44-hud-layout-clear-cache.mjs --yes) so GET /settings reads the
 * migrated docs.
 * Dry run: node --env-file=.env scripts/bf44-hud-layout-dryrun.mjs
 */
const hud = require('../src/modules/settings/data/hud-layout.json');

const COLL = 'gameSetting';
const MIRROR = { TL: 'TR', TR: 'TL', BL: 'BR', BR: 'BL' };

/** MIRROR keeps "< >": each steer arrow takes its partner's flipped spot (Ashish 2026-12-09 FINAL). */
const STEER_PARTNER = { steerLeft: 'steerRight', steerRight: 'steerLeft' };

/** The designed layout, every item mirrored left ↔ right (Editor rule 6). */
function mirroredDefaults() {
  const spot = (id) => hud.items.find((i) => i.id === id).default;
  return hud.items
    .filter((i) => i.default)
    .map((i) => {
      const d = spot(STEER_PARTNER[i.id] || i.id);
      return {
        id: i.id,
        anchor: MIRROR[d.anchor],
        x: d.x,
        y: d.y,
        scale: 1,
        opacity: 1,
      };
    });
}

/** Read-only plan: what `up` would do. */
async function plan(db) {
  const coll = db.collection(COLL);
  const withSide = { 'controls.driftButtonSide': { $exists: true } };
  const leftNoLayout = {
    'controls.driftButtonSide': 'left',
    hudLayout: null,
  };
  const [docs, sides, mirror, leftKept] = await Promise.all([
    coll.countDocuments({}),
    coll
      .aggregate([
        { $match: withSide },
        { $group: { _id: '$controls.driftButtonSide', n: { $sum: 1 } } },
      ])
      .toArray(),
    coll.countDocuments(leftNoLayout),
    coll.countDocuments({
      'controls.driftButtonSide': 'left',
      hudLayout: { $ne: null },
    }),
  ]);
  const bySide = {};
  for (const s of sides) bySide[String(s._id)] = s.n;
  return {
    filters: { withSide, leftNoLayout },
    items: mirroredDefaults(),
    counts: {
      docs,
      withSide: Object.values(bySide).reduce((a, b) => a + b, 0),
      bySide,
      mirror,
      leftWithLayoutKept: leftKept,
    },
  };
}

module.exports = {
  plan,
  mirroredDefaults,

  async up(db) {
    const coll = db.collection(COLL);
    const p = await plan(db);
    const now = new Date();
    await coll.updateMany(p.filters.leftNoLayout, {
      $set: {
        hudLayout: {
          version: hud.version,
          updatedAt: now,
          items: p.items,
        },
        'bf44.mirrored': true,
      },
    });
    await coll.updateMany(p.filters.withSide, [
      { $set: { 'bf44.driftButtonSide': '$controls.driftButtonSide' } },
      { $unset: 'controls.driftButtonSide' },
    ]);
  },

  async down(db) {
    const coll = db.collection(COLL);
    // only layouts the migration wrote and nobody saved over since
    await coll.updateMany({ 'bf44.mirrored': true }, [
      {
        $set: {
          hudLayout: {
            $cond: [
              { $eq: ['$hudLayout.items', { $literal: mirroredDefaults() }] },
              null,
              '$hudLayout',
            ],
          },
        },
      },
    ]);
    await coll.updateMany({ 'bf44.driftButtonSide': { $exists: true } }, [
      { $set: { 'controls.driftButtonSide': '$bf44.driftButtonSide' } },
    ]);
    await coll.updateMany(
      { bf44: { $exists: true } },
      { $unset: { bf44: '' } },
    );
  },
};
