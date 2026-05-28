export const up = async (db, client) => {
  await db.collection('reward-progress').updateMany(
    { 'claimState.bumper_reward_claimed': { $exists: false } },
    {
      $set: {
        'claimState.bumper_reward_claimed': false,
      },
      $unset: {
        streak: '',
      },
    },
  );

  await db.collection('reward-transaction').updateMany(
    { image_no: { $exists: false } },
    {
      $set: {
        image_no: 0,
      },
    },
  );
};

export const down = async (db, client) => {
  await db.collection('reward-progress').updateMany(
    { 'claimState.bumper_reward_claimed': { $exists: true } },
    {
      $unset: {
        'claimState.bumper_reward_claimed': '',
      },
      $set: {
        streak: 0,
      },
    },
  );

  await db.collection('reward-transaction').updateMany(
    { image_no: { $exists: true } },
    {
      $unset: {
        image_no: '',
      },
    },
  );
};
