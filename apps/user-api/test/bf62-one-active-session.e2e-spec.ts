/**
 * BF62 · Authentication #26: one active session per account. A sign-in on a
 * second device ends the first one's session: its socket is told at once, and
 * its calls, refresh and reconnect answer 401 with code SESSION_REPLACED. Every
 * other sign-out keeps the plain 401.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=bf62-one-active-session --testPathIgnorePatterns=prod-live-api
 */
import type { AddressInfo } from 'net';
import request from 'supertest';
import { io, Socket } from 'socket.io-client';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
} from './utils/e2e-harness';
// after the harness: it loads AppModule first, which the auth <-> user import cycle needs
import { AuthService } from '../src/modules/auth/auth.service';
import { UserService } from '../src/modules/user/user.service';

const PLAIN = 'No active session, please login again!';

type Tokens = { access: string; refresh: string; sessionId: string };

function claims(token: string): { session_id: string; user_id: string } {
  return JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  ) as { session_id: string; user_id: string };
}

describe('One active session per account (e2e)', () => {
  let h: E2eHarness;
  let url: string;
  const sockets: Socket[] = [];

  /** One more sign-in to an existing guest, as a second phone does. */
  async function signIn(authId: string): Promise<Tokens> {
    const res = await request(h.server)
      .post('/auth/login/guest')
      .send({ auth_id: authId, primaryPlatform: 0 });
    expect(res.status).toBe(200);
    const access = res.body.access_token as string;
    return {
      access,
      refresh: res.body.refresh_token as string,
      sessionId: claims(access).session_id,
    };
  }

  const call = (token: string) =>
    request(h.server).get('/user/find').set(h.authHeader(token));
  const refresh = (token: string) =>
    request(h.server).post('/auth/refresh').set(h.authHeader(token));

  function open(token: string): Socket {
    const socket = io(`${url}/socket`, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      timeout: 15000,
    });
    sockets.push(socket);
    return socket;
  }

  function once<T>(socket: Socket, event: string, ms = 15000): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Timeout waiting for "${event}"`)),
        ms,
      );
      socket.once(event, (payload: T) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
  }

  beforeAll(async () => {
    h = await createE2eHarness();
    await h.app.listen(0, '127.0.0.1');
    const { port } = h.app.getHttpServer().address() as AddressInfo;
    url = `http://127.0.0.1:${port}`;
  }, 120000);

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await closeHarness(h);
  });

  it('the first device gets SESSION_REPLACED on a call and on refresh; the second works', async () => {
    const guest = await h.auth('bf62-rest');
    expect((await call(guest.accessToken)).status).toBe(200);

    const second = await signIn(guest.authId);

    const refused = await call(guest.accessToken);
    expect(refused.status).toBe(401);
    expect(refused.body).toEqual({
      statusCode: 401,
      error: 'Unauthorized',
      code: 'SESSION_REPLACED',
      message: PLAIN,
    });

    const refusedRefresh = await refresh(guest.refreshToken);
    expect(refusedRefresh.status).toBe(401);
    expect(refusedRefresh.body).toMatchObject({
      code: 'SESSION_REPLACED',
      message: PLAIN,
    });

    expect((await call(second.access)).status).toBe(200);
    const rotated = await refresh(second.refresh);
    expect(rotated.status).toBe(200);
    expect((await call(rotated.body.access_token as string)).status).toBe(200);
  }, 60000);

  it('a sign-in that lands while the first device refreshes keeps its own session', async () => {
    const guest = await h.auth('bf62-race');
    const users = h.app.get(UserService);
    const accStatus = users.findAccStatusById.bind(users);
    let second!: Tokens;
    // after the refresh checked its session, before it stores the new token
    const gap = jest
      .spyOn(users, 'findAccStatusById')
      .mockImplementationOnce(async (id) => {
        second = await signIn(guest.authId);
        return accStatus(id);
      });

    const refused = await refresh(guest.refreshToken);
    gap.mockRestore();
    expect(refused.status).toBe(401);
    expect(refused.body).toMatchObject({ code: 'SESSION_REPLACED' });

    const key = `sessions:${guest.mongoId}`;
    expect(await h.redis.hget(key, 'session_id')).toBe(second.sessionId);
    await h.redis.pexpire(key, 60_000);
    const rotated = await refresh(second.refresh);
    expect(rotated.status).toBe(200);
    expect((await call(rotated.body.access_token as string)).status).toBe(200);

    // an ordinary refresh still writes a readable expiry and renews the TTL
    const stored = await h.redis.hgetall(key);
    expect(new Date(stored!.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(Number(stored!.rotatedAt)).toBeGreaterThan(0);
    expect(await h.redis.pttl(key)).toBeGreaterThan(60_000);
  }, 60000);

  it('the first device is told on its open socket and disconnected; the second device socket stays', async () => {
    const guest = await h.auth('bf62-socket');
    const first = open(guest.accessToken);
    expect(await once<{ status: number }>(first, 'message')).toMatchObject({
      status: 202,
    });

    const told = once<Record<string, unknown>>(first, 'session:replaced');
    const dropped = once<string>(first, 'disconnect');
    const second = await signIn(guest.authId);

    expect(await told).toEqual({
      status: 401,
      code: 'SESSION_REPLACED',
      session_id: claims(guest.accessToken).session_id,
    });
    await dropped;

    const other = open(second.access);
    const otherTold = jest.fn();
    other.on('session:replaced', otherTold);
    expect(await once<{ status: number }>(other, 'message')).toMatchObject({
      status: 202,
    });

    // The first device tries to come back: refused with the code, the second one unaffected.
    const back = open(guest.accessToken);
    const error = await once<Error & { data?: unknown }>(back, 'connect_error');
    expect(error.message).toBe('Unauthorized');
    expect(error.data).toEqual({ status: 401, code: 'SESSION_REPLACED' });

    await new Promise((r) => setTimeout(r, 1500));
    expect(other.connected).toBe(true);
    expect(otherTold).not.toHaveBeenCalled();
  }, 60000);

  it('a sign-in that lands while the first device signs out keeps its own session', async () => {
    const guest = await h.auth('bf62-logout-race');
    const auth = h.app.get(AuthService);
    const logout = auth.logout.bind(auth);
    let second!: Tokens;
    // after the guard let the sign-out through, before it ends the session
    const gap = jest
      .spyOn(auth, 'logout')
      .mockImplementationOnce(async (...args) => {
        second = await signIn(guest.authId);
        return logout(...args);
      });

    const out = await request(h.server)
      .post('/auth/logout')
      .set(h.authHeader(guest.accessToken));
    gap.mockRestore();
    expect(out.status).toBe(200);

    expect((await call(second.access)).status).toBe(200);
    expect((await refresh(second.refresh)).status).toBe(200);
    expect((await call(guest.accessToken)).body).toMatchObject({
      code: 'SESSION_REPLACED',
    });
  }, 60000);

  it('sign-out and an expired session keep the plain 401', async () => {
    const out = await h.auth('bf62-logout');
    const loggedOut = await request(h.server)
      .post('/auth/logout')
      .set(h.authHeader(out.accessToken));
    expect(loggedOut.status).toBe(200);

    const expired = await h.auth('bf62-expired');
    await h.redis.hset(`sessions:${expired.mongoId}`, {
      expiresAt: new Date(Date.now() - 1000),
    });

    for (const s of [out, expired]) {
      for (const res of [
        await call(s.accessToken),
        await refresh(s.refreshToken),
      ]) {
        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          statusCode: 401,
          error: 'Unauthorized',
          message: PLAIN,
        });
      }
    }
  }, 60000);
});
