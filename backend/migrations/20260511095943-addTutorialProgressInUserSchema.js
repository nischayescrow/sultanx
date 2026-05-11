/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const up = async (db, client) => {
  await db
    .collection('users')
    .updateMany(
      { tutorial_progress: { $exists: false } },
      { $set: { tutorial_progress: 0 } },
    );
};

/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const down = async (db, client) => {
  await db
    .collection('users')
    .updateMany(
      { tutorial_progress: { $exists: true } },
      { $unset: { tutorial_progress: '' } },
    );
};
