/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const up = async (db, client) => {
  await db
    .collection('match-player-data')
    .updateMany(
      { isPrivateRoom: { $exists: false } },
      { $set: { isPrivateRoom: false } },
    );
};

/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const down = async (db, client) => {
  await db
    .collection('match-player-data')
    .updateMany(
      { isPrivateRoom: { $exists: true } },
      { $unset: { isPrivateRoom: '' } },
    );
};
