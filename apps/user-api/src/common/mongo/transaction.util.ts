import type { ClientSession, Connection } from 'mongoose';

/** Multi-document transactions need a replica set; off until MONGO_TRANSACTIONS=true. */
export function isMongoTransactionsEnabled(): boolean {
  return process.env.MONGO_TRANSACTIONS === 'true';
}

/**
 * Runs `fn` inside a Mongo transaction (driver retries transient errors).
 * Any throw aborts the transaction; side effects outside Mongo (Redis, sockets) belong after commit.
 */
export async function runInMongoTransaction<T>(
  connection: Connection,
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  return connection.transaction(fn);
}
