/**
 * BF84: a Redis or MongoDB connection error for the log, without secrets.
 *
 * The whole error object must never be logged: an ioredis error carries the
 * command that failed, and the AUTH / HELLO command holds the password in its
 * arguments (seen with "ERR max number of clients reached"); a driver error
 * can quote a connection URL. Only the error name, its message with every URL
 * and known secret masked, and its code are kept.
 */
export function safeConnError(
  err: unknown,
  secrets: readonly (string | undefined)[] = connectionSecrets(),
): string {
  const e = (typeof err === 'object' && err !== null ? err : {}) as {
    name?: unknown;
    message?: unknown;
    code?: unknown;
  };
  const name = typeof e.name === 'string' && e.name ? e.name : 'Error';
  const raw =
    typeof e.message === 'string'
      ? e.message
      : err instanceof Object
        ? ''
        : String(err);
  let message = raw.replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>');
  for (const secret of secrets) {
    if (secret && secret.length >= 3)
      message = message.split(secret).join('***');
  }
  const code =
    typeof e.code === 'string' || typeof e.code === 'number'
      ? ` (code ${e.code})`
      : '';
  return `${name}: ${message}${code}`;
}

/** The Redis password and the MongoDB URL's password, as set in the env. */
export function connectionSecrets(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const secrets = [env.REDIS_PASSWORD ?? ''];
  const mongo = env.MONGODB_URI;
  if (mongo) {
    const match = /^[a-z][a-z0-9+.-]*:\/\/[^:/@]*:([^@/]*)@/i.exec(mongo);
    if (match?.[1]) {
      secrets.push(match[1]);
      try {
        secrets.push(decodeURIComponent(match[1]));
      } catch {
        // not percent-encoded: the raw value is enough
      }
    }
  }
  return secrets.filter((s) => s.length > 0);
}
