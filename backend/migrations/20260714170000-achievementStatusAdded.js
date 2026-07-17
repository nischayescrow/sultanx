export const up = async (db) => {
  await db
    .collection('achievement')
    .updateMany({ status: { $exists: false } }, { $set: { status: 1 } });
};

export const down = async (db) => {
  await db.collection('achievement').updateMany({}, { $unset: { status: '' } });
};
