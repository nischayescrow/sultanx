module.exports = {
  /**
   * @param db {import('mongodb').Db}
   * @param client {import('mongodb').MongoClient}
   * @returns {Promise<void>}
   */
  async up(db, client) {
    const users = await db
      .collection('users')
      .find({ authType: { $exists: true }, authId: { $exists: true } })
      .toArray();
    const migrationData = [];

    for (const user of users) {
      migrationData.push({
        userId: user._id,
        authType: user.authType,
        authId: user.authId,
      });
    }

    await db.collection('userAuthProviders').insertMany(migrationData);

    await db.collection('users').updateMany(
      { _id: { $in: users.map((user) => user._id) } },
      {
        $unset: {
          authType: '',
          authId: '',
          password: '',
          authIdVerified: '',
        },
      },
    );
  },

  /**
   * @param db {import('mongodb').Db}
   * @param client {import('mongodb').MongoClient}
   * @returns {Promise<void>}
   */
  async down(db, client) {},
};
