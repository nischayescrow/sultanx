// BF35: after migrate:up of 20261202120000-bf35StarterPhotoFrame, drops the
// cached inventories (PHO-S01 / PFR-S01 owned + equipped) and the cached store
// lists (NFR-001 retired), and the cached default payload (playerInventoryData:*).
//
// One Redis client (same host / prefix as RedisModule). Prints key counts only,
// never the host, user or password.
//
//   node --env-file=.env scripts/bf35-starter-photo-frame-clear-cache.mjs         (count only)
//   node --env-file=.env scripts/bf35-starter-photo-frame-clear-cache.mjs --yes   (delete)
import Redis from 'ioredis';

const PREFIX = 'driftgame:';
const PATTERNS = ['playerInventoryData:*', 'store:list:*'];
const doDelete = process.argv.includes('--yes');

const safe = (err) => `${err?.name ?? 'Error'} ${err?.code ?? ''}`.trim();

const redis = new Redis({
  host: process.env.REDIS_HOST,
  port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
  username: process.env.REDIS_USERNAME,
  password: process.env.REDIS_PASSWORD,
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  retryStrategy: () => null,
});
// ioredis errors can carry the AUTH args: print the error kind only.
redis.on('error', (err) => console.error('redis error:', safe(err)));

try {
  await redis.connect();
  const result = {};
  for (const p of PATTERNS) {
    let cursor = '0';
    let found = 0;
    let deleted = 0;
    do {
      const [next, keys] = await redis.scan(
        cursor,
        'MATCH',
        PREFIX + p,
        'COUNT',
        500,
      );
      cursor = next;
      found += keys.length;
      if (doDelete && keys.length) deleted += await redis.unlink(...keys);
    } while (cursor !== '0');
    result[p] = doDelete ? { found, deleted } : { found };
  }
  console.log(
    doDelete ? 'deleted:' : 'dry run (pass --yes to delete):',
    JSON.stringify(result),
  );
} catch (err) {
  console.error('failed:', safe(err));
  process.exitCode = 1;
} finally {
  redis.disconnect();
}
