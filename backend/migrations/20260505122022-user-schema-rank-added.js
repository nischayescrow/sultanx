/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const up = async (db, client) => {
  await db
    .collection('users')
    .updateMany({ rank: { $exists: false } }, { $set: { rank: 0 } });
};

/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const down = async (db, client) => {
  await db
    .collection('users')
    .updateMany({ rank: { $exists: true } }, { $unset: { rank: '' } });
};
