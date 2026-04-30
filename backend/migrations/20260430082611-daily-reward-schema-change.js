/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const up = async (db, client) => {
  await db.collection('daily-reward').updateMany(
    {
      startDate: { $exists: false },
      endDate: { $exists: false },
      displayName: { $exists: false },
    },
    {
      $unset: { version: '' },
      $set: {
        startDate: new Date(),
        endDate: new Date(),
        displayName: null,
      },
    },
  );
};

/**
 * @param db {import('mongodb').Db}
 * @param client {import('mongodb').MongoClient}
 * @returns {Promise<void>}
 */
export const down = async (db, client) => {
  await db.collection('daily-reward').updateMany(
    {},
    {
      $set: { version: '1.1' },
      $unset: {
        startDate: '',
        endDate: '',
        displayName: '',
      },
    },
  );
};
