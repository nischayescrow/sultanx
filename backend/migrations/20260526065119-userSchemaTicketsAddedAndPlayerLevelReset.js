export const up = async (db, client) => {
  await db
    .collection('users')
    .updateMany(
      {},
      { $set: { totalTickets: 0, level_target: 0, level: 1, rank: 0 } },
    );
};

export const down = async (db, client) => {
  await db
    .collection('albums')
    .updateOne({ artist: 'The Beatles' }, { $set: { blacklisted: false } });
};
