/**
 * M16 · Garage plates: "no plate" is null, not 0.
 *
 * `car-configs.eqpPlateNumber` (and the factory kit's
 * `defaultConfig.eqpPlateNumber`) stored 0 for "no plate" (the shared default
 * 4235 shows). A plate whose asset id is 0 could therefore never be equipped:
 * the Garage saved it as 0 and read it back as the default, and the legacy
 * client (which reads the field as int? with `>= 0`) showed plate 0 on every
 * car with an empty slot. From now on null = no plate and 0 is a plate.
 *
 * `up`: every 0 becomes null (a 0 never meant plate 0: the server could not
 * store one). A second run changes nothing.
 * `down`: null (and a missing field) becomes 0 again.
 *
 * Restart the API afterwards (or wait 5 minutes) so the Redis copies
 * `carConfigData:*` refresh.
 */
const COLL = 'car-configs';

module.exports = {
  async up(db) {
    const coll = db.collection(COLL);
    const top = await coll.updateMany(
      { eqpPlateNumber: 0 },
      { $set: { eqpPlateNumber: null } },
    );
    const kit = await coll.updateMany(
      { 'defaultConfig.eqpPlateNumber': 0 },
      { $set: { 'defaultConfig.eqpPlateNumber': null } },
    );
    console.log(
      `m16PlateNullEmpty up: ${top.modifiedCount} configs, ${kit.modifiedCount} kits`,
    );
  },

  async down(db) {
    const coll = db.collection(COLL);
    const top = await coll.updateMany(
      { eqpPlateNumber: null },
      { $set: { eqpPlateNumber: 0 } },
    );
    const kit = await coll.updateMany(
      {
        defaultConfig: { $type: 'object' },
        'defaultConfig.eqpPlateNumber': null,
      },
      { $set: { 'defaultConfig.eqpPlateNumber': 0 } },
    );
    console.log(
      `m16PlateNullEmpty down: ${top.modifiedCount} configs, ${kit.modifiedCount} kits`,
    );
  },
};
