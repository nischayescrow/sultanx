/**
 * Replaces car.defaultDecalPlacement with defaultDecalGeometry (geometry only).
 *
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
module.exports = {
  async up(db) {
    const cars = db.collection('cars');
    const docs = await cars.find({}).toArray();

    if (docs.length < 1) return;

    await cars.bulkWrite(
      docs.map((doc) => ({
        updateOne: {
          filter: { _id: doc._id },
          update: {
            $set: {
              defaultDecalGeometry: (Array.isArray(doc.defaultDecalPlacement)
                ? doc.defaultDecalPlacement
                : []
              ).map(({ location, radius, angle }) => ({
                location: location ?? 0,
                radius: radius ?? 0,
                angle: angle ?? 0,
              })),
            },
            $unset: { defaultDecalPlacement: '' },
          },
        },
      })),
    );
  },

  async down(db) {
    const cars = db.collection('cars');
    const docs = await cars.find({}).toArray();

    if (docs.length < 1) return;

    await cars.bulkWrite(
      docs.map((doc) => ({
        updateOne: {
          filter: { _id: doc._id },
          update: {
            $set: {
              defaultDecalPlacement: (Array.isArray(doc.defaultDecalGeometry)
                ? doc.defaultDecalGeometry
                : []
              ).map(({ location, radius, angle }) => ({
                decalAssetId: 0,
                location: location ?? 0,
                radius: radius ?? 0,
                angle: angle ?? 0,
              })),
            },
            $unset: { defaultDecalGeometry: '' },
          },
        },
      })),
    );
  },
};
