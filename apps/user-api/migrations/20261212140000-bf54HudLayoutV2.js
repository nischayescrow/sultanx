/**
 * BF54 · GDD 2026-12-12 (b) (Settings › HUD Layout › Saved data #1 / #5;
 * LAYOUT PER MODE): the HUD layout is one layout PER MODE, version 2:
 * `{ version: 2, updatedAt, modes: { duel · elimination · driftClub ·
 * training · royalChase · dhc: { mirror, items } } }`.
 *
 * Migration #5: a version 1 layout (one for every mode, BF44) is copied to
 * every mode once, then saved as version 2. EXIT CAR starts at its default.
 * The copy is the same as the API's `hudLayoutV1ToV2`
 * (src/modules/settings/hud-layout.ts; a unit test keeps the two equal):
 * - each mode keeps only the ids it has (hud-layout.json `v2.modes`), and
 *   only the Captain's steering choice (`controls.gameControlType`): the
 *   steer pair or the wheel (one choice per mode, user 2026-12-12); a lone
 *   steer arrow is dropped;
 * - `mirror` = the gas on the left (as the BF44 editor read it); items stay
 *   as they were shown;
 * - a standings item still on its version 1 default spot (or its mirror) gets
 *   Drift Club's own default spot there (version 1: "until moved, each mode
 *   keeps its own default spot").
 * `updatedAt` stays, so "the newest copy wins" is unchanged. The version 1
 * copy is kept in `bf54.hudLayoutV1` so `down` can put it back.
 *
 * `up` can run twice (only version 1 docs change). Each write is guarded
 * against a layout saved in between (same `updatedAt`, still version 1).
 * The API also reads a version 1 doc as version 2, so cached settings docs
 * need no clearing.
 */
const hud = require('../src/modules/settings/data/hud-layout.json');

const COLL = 'gameSetting';
const MODES = Object.keys(hud.v2.modes);
const MIRROR = { TL: 'TR', TR: 'TL', BL: 'BR', BR: 'BL' };
const PAIR = ['steerLeft', 'steerRight'];
/** GameControlType.STEERING_WHEEL (game-setting.schema.ts). */
const STEERING_WHEEL = 1;

const isLeft = (a) => a === 'TL' || a === 'BL';
const has = (mode, id) => hud.v2.modes[mode].ids.includes(id);
const v1Default = (id) => {
  const i = hud.items.find((x) => x.id === id);
  return i ? i.default : null;
};
const modeDefault = (mode, id) =>
  (hud.v2.modes[mode].defaults || {})[id] || v1Default(id);
const sameSpot = (a, b) =>
  !!b &&
  a.anchor === b.anchor &&
  Math.abs(a.x - b.x) < 0.26 &&
  Math.abs(a.y - b.y) < 0.26;

/** A version 1 doc: `items` and no `modes` (no version = 1). */
const V1 = {
  hudLayout: { $ne: null },
  'hudLayout.items': { $type: 'array' },
  'hudLayout.modes': { $exists: false },
  $or: [
    { 'hudLayout.version': 1 },
    { 'hudLayout.version': { $exists: false } },
  ],
};

/** Saved data #5: the version 1 items copied to every mode. */
function v1ToV2Modes(items, wheel) {
  const gas = items.find((i) => i.id === 'gas');
  const mirror = !!gas && isLeft(gas.anchor);
  const st1 = v1Default('standings');
  const modes = {};
  for (const mode of MODES) {
    let list = items
      .filter((i) => has(mode, i.id) && i.id !== 'exitCar')
      .filter((i) =>
        wheel ? !PAIR.includes(i.id) : i.id !== 'steerWheel',
      )
      .map((i) => ({
        id: i.id,
        anchor: i.anchor,
        x: i.x,
        y: i.y,
        scale: i.scale,
        opacity: i.opacity,
      }));
    if (list.filter((i) => PAIR.includes(i.id)).length === 1)
      list = list.filter((i) => !PAIR.includes(i.id));
    const own = modeDefault(mode, 'standings');
    const st = list.find((i) => i.id === 'standings');
    if (st && own && st1 && own !== st1) {
      const home = mirror ? { ...st1, anchor: MIRROR[st1.anchor] } : st1;
      if (sameSpot(st, home)) {
        st.anchor = mirror ? MIRROR[own.anchor] : own.anchor;
        st.x = own.x;
        st.y = own.y;
      }
    }
    modes[mode] = { mirror, items: list };
  }
  return modes;
}

/** One doc's version 2 layout. */
function toV2(doc) {
  const l = doc.hudLayout;
  const wheel = (doc.controls || {}).gameControlType === STEERING_WHEEL;
  return {
    version: hud.v2.version,
    updatedAt: l.updatedAt,
    modes: v1ToV2Modes(l.items || [], wheel),
  };
}

/** Read-only plan: what `up` would do. */
async function plan(db) {
  const coll = db.collection(COLL);
  const [docs, v1, v2] = await Promise.all([
    coll.countDocuments({}),
    coll.countDocuments(V1),
    coll.countDocuments({ 'hudLayout.version': hud.v2.version }),
  ]);
  return { filter: V1, counts: { docs, v1, v2 } };
}

module.exports = {
  plan,
  toV2,
  v1ToV2Modes,

  async up(db) {
    const coll = db.collection(COLL);
    const cursor = coll.find(V1, {
      projection: { hudLayout: 1, 'controls.gameControlType': 1 },
    });
    for await (const doc of cursor) {
      await coll.updateOne(
        {
          _id: doc._id,
          'hudLayout.updatedAt': doc.hudLayout.updatedAt,
          'hudLayout.modes': { $exists: false },
        },
        {
          $set: { hudLayout: toV2(doc), 'bf54.hudLayoutV1': doc.hudLayout },
        },
      );
    }
  },

  async down(db) {
    const coll = db.collection(COLL);
    // only layouts the migration wrote and nobody saved over since
    const cursor = coll.find(
      { 'bf54.hudLayoutV1': { $exists: true } },
      { projection: { hudLayout: 1, bf54: 1 } },
    );
    for await (const doc of cursor) {
      const v1 = doc.bf54.hudLayoutV1;
      const untouched =
        doc.hudLayout &&
        doc.hudLayout.version === hud.v2.version &&
        new Date(doc.hudLayout.updatedAt).getTime() ===
          new Date(v1.updatedAt).getTime();
      await coll.updateOne(
        { _id: doc._id },
        untouched
          ? { $set: { hudLayout: v1 }, $unset: { bf54: '' } }
          : { $unset: { bf54: '' } },
      );
    }
  },
};
