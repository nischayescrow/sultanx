/**
 * `POST /wallet/admin/credit` (MF1 A5), deprecated: since M26d (Maulik §87.3)
 * a thin alias of the test-account gift. ADMIN only (LIVE_OPS and SUPPORT get
 * 403), flagged test accounts only, a retried key is a replay, and the gift
 * is audited with its reason. Disposable guests only; their ledger rows are
 * deleted afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=wallet-admin-credit
 */
import { randomUUID } from 'crypto';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';

describe('Admin wallet credit through the ledger (e2e)', () => {
  let h: E2eHarness;
  let admin: GuestSession;
  let liveOps: GuestSession;
  let support: GuestSession;
  let player: GuestSession;

  const setRole = (s: GuestSession, role: number) =>
    h.connection
      .collection('users')
      .updateOne({ _id: new Types.ObjectId(s.mongoId) }, { $set: { role } });

  beforeAll(async () => {
    h = await createE2eHarness();
    admin = await h.auth('wallet-admin-admin');
    liveOps = await h.auth('wallet-admin-liveops');
    support = await h.auth('wallet-admin-support');
    player = await h.auth('wallet-admin-player');
    await setRole(admin, 1);
    await setRole(liveOps, 2);
    await setRole(support, 7);
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(player.mongoId) },
        { $set: { isTestAccount: true } },
      );
  }, 180000);

  afterAll(async () => {
    try {
      await h.connection
        .collection('wallet_transactions')
        .deleteMany({ userId: new Types.ObjectId(player.mongoId) });
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  const credit = (s: GuestSession, body: Record<string, unknown>) =>
    request(h.server)
      .post('/wallet/admin/credit')
      .set(h.authHeader(s.accessToken))
      .send(body);

  const rg = async () =>
    (
      await request(h.server)
        .get('/wallet/balances')
        .set(h.authHeader(player.accessToken))
    ).body.data.totalRg as number;

  it('only ADMIN may credit', async () => {
    const body = {
      user_id: player.mongoId,
      currency: 'RG',
      amount: 5,
      reason: 'e2e refused',
      idempotency_key: `e2e-${randomUUID().slice(0, 8)}`,
    };
    expect((await credit(liveOps, body)).status).toBe(403);
    expect((await credit(support, body)).status).toBe(403);
    expect((await credit(player, body)).status).toBe(403);
  });

  it('a real (unflagged) account is refused', async () => {
    const real = await h.auth('wallet-admin-real');
    const res = await credit(admin, {
      user_id: real.mongoId,
      currency: 'RG',
      amount: 5,
      reason: 'e2e real account',
      idempotency_key: `e2e-${randomUUID().slice(0, 8)}`,
    });
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toContain('NOT_TEST_ACCOUNT');
  });

  it('credits RG once per key and writes an audit row', async () => {
    const before = await rg();
    const key = `e2e-${randomUUID().slice(0, 8)}`;
    const body = {
      user_id: player.mongoId,
      currency: 'RG',
      amount: 5,
      reason: `e2e admin credit ${key}`,
      idempotency_key: key,
    };
    const first = await credit(admin, body);
    expect(first.status).toBe(200);
    expect(first.headers['deprecation']).toBe('true');
    expect(first.body.data).toMatchObject({
      amount: 5,
      balanceAfter: before + 5,
      idempotentReplay: false,
    });
    const again = await credit(admin, body);
    expect(again.body.data.idempotentReplay).toBe(true);
    expect(await rg()).toBe(before + 5);

    const audit = await h.connection.collection('admin_audit_log').findOne({
      target: `user:${player.mongoId}:test-gift`,
      reason: body.reason,
    });
    expect(audit).toMatchObject({ role: 'ADMIN', outcome: 'ok' });
  });

  it('400 for a bad body, 404 for an unknown player', async () => {
    const bad = await credit(admin, {
      user_id: player.mongoId,
      currency: 'COINS',
      amount: 5,
      reason: 'x',
      idempotency_key: 'short',
    });
    expect(bad.status).toBe(400);
    const missing = await credit(admin, {
      user_id: new Types.ObjectId().toHexString(),
      currency: 'RG',
      amount: 5,
      reason: 'e2e missing player',
      idempotency_key: `e2e-${randomUUID().slice(0, 8)}`,
    });
    expect(missing.status).toBe(404);
  });
});
