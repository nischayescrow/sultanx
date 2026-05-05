/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const up = async (db, client) => {
  await db
    .collection('users')
    .updateMany({ level: { $exists: false } }, { $set: { level: 0 } });
};

/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const down = async (db, client) => {
  await this.db
    .collection('users')
    .updateMany({ level: { $exists: true } }, { $unset: { level: '' } });
};
