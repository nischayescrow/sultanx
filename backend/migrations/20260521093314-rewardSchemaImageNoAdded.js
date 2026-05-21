/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const up = async (db, client) => {
  await db
    .collection('reward')
    .updateMany({ image_no: { $exists: false } }, { $set: { image_no: 1 } });
};

/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const down = async (db, client) => {
  await db
    .collection('reward')
    .updateMany({ image_no: { $exists: true } }, { $unset: { image_no: '' } });
};
