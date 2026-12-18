import { connectionSecrets, safeConnError } from './safe-conn-error';

/** BF84: connection errors are logged without the password or the URL. */
describe('safeConnError (BF84)', () => {
  const PASSWORD = 'pa55-word-for-test';

  /** An ioredis reply error on AUTH, as the full-pool case raises it. */
  const authError = () =>
    Object.assign(new Error('ERR max number of clients reached'), {
      name: 'ReplyError',
      command: { name: 'auth', args: ['default', PASSWORD] },
    });

  it('keeps name and message, never the command that holds the password', () => {
    const line = safeConnError(authError(), [PASSWORD]);
    expect(line).toBe('ReplyError: ERR max number of clients reached');
    expect(line).not.toContain(PASSWORD);
    expect(line).not.toContain('auth');
  });

  it('adds the code', () => {
    const err = Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:6379'), {
      code: 'ECONNREFUSED',
    });
    expect(safeConnError(err, [])).toBe(
      'Error: connect ECONNREFUSED 10.0.0.1:6379 (code ECONNREFUSED)',
    );
  });

  it('masks any URL and any known secret inside the message', () => {
    const err = new Error(
      `bad uri mongodb+srv://captain:${PASSWORD}@cluster0.example.net/db and ${PASSWORD} again`,
    );
    const line = safeConnError(err, [PASSWORD]);
    expect(line).toBe('Error: bad uri <url> and *** again');
    expect(line).not.toContain(PASSWORD);
  });

  it('a non-Error value is logged without its fields', () => {
    expect(safeConnError({ password: PASSWORD }, [PASSWORD])).toBe('Error: ');
    expect(safeConnError('plain text', [])).toBe('Error: plain text');
  });

  it('finds the Redis password and the MongoDB URL password in the env', () => {
    expect(
      connectionSecrets({
        REDIS_PASSWORD: 'redis-secret',
        MONGODB_URI: 'mongodb+srv://user:p%40ss@host.example.net/db',
      } as NodeJS.ProcessEnv),
    ).toEqual(['redis-secret', 'p%40ss', 'p@ss']);
    expect(connectionSecrets({} as NodeJS.ProcessEnv)).toEqual([]);
  });

  it('by default masks the secrets of the running env', () => {
    const before = process.env.REDIS_PASSWORD;
    process.env.REDIS_PASSWORD = PASSWORD;
    try {
      expect(safeConnError(new Error(`auth ${PASSWORD} refused`))).toBe(
        'Error: auth *** refused',
      );
    } finally {
      if (before === undefined) delete process.env.REDIS_PASSWORD;
      else process.env.REDIS_PASSWORD = before;
    }
  });
});
