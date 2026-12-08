import { Connection, Types } from 'mongoose';

/**
 * TC-827 · Authentication #5: an RG spend needs a signed-up Captain (an active
 * Google / Apple provider next to the guest one). Marks an e2e guest as signed
 * up with Google; idempotent. The harness cleanup removes the row with the
 * user (`userAuthProviders` is a userId collection).
 */
export async function signUp(
  connection: Connection,
  session: { mongoId: string },
): Promise<void> {
  const userId = new Types.ObjectId(session.mongoId);
  await connection.collection('userAuthProviders').updateOne(
    { userId, authType: 0 },
    {
      $setOnInsert: {
        userId,
        authType: 0, // Google
        authId: `e2e-signup-google-${session.mongoId}`,
        metaData: {},
        status: 0, // active
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    },
    { upsert: true },
  );
}
