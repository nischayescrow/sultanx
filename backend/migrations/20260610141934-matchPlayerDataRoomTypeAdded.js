export const up = async (db, client) => {
  await db
    .collection('match-player-data')
    .updateMany({ room_type: { $exists: false } }, { $set: { room_type: 0 } });
};

export const down = async (db, client) => {
  await db
    .collection('match-player-data')
    .updateMany(
      { room_type: { $exists: true } },
      { $unset: { room_type: '' } },
    );
};
