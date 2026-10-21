import Redis from 'ioredis';

/**
 * Closes an ioredis client on shutdown. A ready client gets QUIT (flushes
 * pending replies); any other state is dropped so a lazy or reconnecting
 * client never opens a connection just to close it.
 */
export async function closeRedisClient(client: Redis): Promise<void> {
  if (client.status === 'end') return;
  if (client.status !== 'ready') {
    client.disconnect();
    return;
  }
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
}
