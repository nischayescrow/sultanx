export const up = async (db, client) => {
  await db.collection('users').updateMany({}, { $set: { rank: 6 } });
};

export const down = async (db, client) => {
  await db.collection('users').updateMany({}, { $set: { rank: 0 } });
};
