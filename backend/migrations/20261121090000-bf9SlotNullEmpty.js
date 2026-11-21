/**
 * BF9 · Per-car Garage slots: "empty" is null, not 0.
 *
 * `car-configs.eqpRims / eqpExhaustFx / eqpUnderglow / eqpDriftTail /
 * eqpEngineSound / eqpHornSound / eqpPlateDecoration` (and the factory kit's
 * `defaultConfig.*`) stored 0 for an empty slot. Asset id 0 is a real item on
 * these slots (TRL-001 Sand Scratch, UGL-001 White Glow, EXH-001 Spark Trail,
 * ENG-001 Deep V8 Rumble, HRN-001 Classic Horn), so those could be bought but
 * never equipped. From BF9 on, null = empty and 0 is the item (as
 * `eqpPlateNumber` since `20261117090000-m16PlateNullEmpty`).
 *
 * Rows the BF9 API writes carry `slotEmptyNull: true`. A row without it was
 * written before BF9: its 0s are empty slots, and the API already reads them
 * so (and upgrades a row when it writes it). This migration converts the rest.
 *
 * `up`: on rows without the mark, every 0 on those fields becomes null and the
 * row is marked. Marked rows are never touched (their 0 is asset 0), so `up`
 * is safe at any time after the BF9 API is live, and a second run changes
 * nothing.
 * `down`: on marked rows, null on those fields becomes 0 and the mark is
 * removed (pre-BF9 code reads 0 as empty). A 0 that was asset 0 stays 0, which
 * pre-BF9 code reads as empty: equipped id-0 items come off.
 *
 * Dry run (read only, counts): node --env-file=.env scripts/bf9-slot-null-empty-dryrun.mjs
 *
 * Restart the API afterwards (or wait 5 minutes) so the Redis copies
 * `carConfigData:*` refresh (the API reads either form correctly meanwhile).
 */
const COLL = 'car-configs';
const TAG = 'bf9SlotNullEmpty';
const MARK = 'slotEmptyNull';
const FIELDS = [
  'eqpRims',
  'eqpExhaustFx',
  'eqpUnderglow',
  'eqpDriftTail',
  'eqpEngineSound',
  'eqpHornSound',
  'eqpPlateDecoration',
];
const PATHS = [...FIELDS, ...FIELDS.map((f) => `defaultConfig.${f}`)];
const PRE_BF9 = { [MARK]: { $ne: true } };
const BF9 = { [MARK]: true };

/** Read only: rows in all, pre-BF9 rows, and the 0s `up` would turn into null. */
async function plan(db) {
  const coll = db.collection(COLL);
  const counts = {
    rows: await coll.countDocuments({}),
    marked: await coll.countDocuments(BF9),
    preBf9Rows: await coll.countDocuments(PRE_BF9),
  };
  const zeros = {};
  for (const path of PATHS) {
    zeros[path] = await coll.countDocuments({ ...PRE_BF9, [path]: 0 });
  }
  counts.zerosToNull = zeros;
  counts.preBf9RowsWithAZero = await coll.countDocuments({
    ...PRE_BF9,
    $or: PATHS.map((path) => ({ [path]: 0 })),
  });
  return { counts };
}

module.exports = {
  plan,

  async up(db) {
    const coll = db.collection(COLL);
    const changed = {};
    for (const path of PATHS) {
      const res = await coll.updateMany(
        { ...PRE_BF9, [path]: 0 },
        { $set: { [path]: null } },
      );
      changed[path] = res.modifiedCount;
    }
    const marked = await coll.updateMany(PRE_BF9, { $set: { [MARK]: true } });
    console.log(
      `${TAG} up: marked ${marked.modifiedCount} rows; 0 → null ${JSON.stringify(changed)}`,
    );
  },

  async down(db) {
    const coll = db.collection(COLL);
    const changed = {};
    for (const path of PATHS) {
      const filter = path.startsWith('defaultConfig.')
        ? { ...BF9, defaultConfig: { $type: 'object' }, [path]: null }
        : { ...BF9, [path]: null };
      const res = await coll.updateMany(filter, { $set: { [path]: 0 } });
      changed[path] = res.modifiedCount;
    }
    const unmarked = await coll.updateMany(BF9, { $unset: { [MARK]: '' } });
    console.log(
      `${TAG} down: unmarked ${unmarked.modifiedCount} rows; null → 0 ${JSON.stringify(changed)}`,
    );
  },
};
