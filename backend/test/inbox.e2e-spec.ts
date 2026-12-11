/**
 * P7.18 Inbox on the full AppModule (dev Mongo + Redis):
 * - a receipt is still listed after 91 days, a support reply is not (R19);
 * - retrying (or racing) the same source event writes one message;
 * - list paging, unread count, mark read (POST), socket `inbox:unread`;
 * - the account purge has an `inbox` step.
 * Messages are written through InboxService (writers are P5/P6/P8).
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=inbox
 */
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import request from 'supertest';
import { ClockService } from '../src/modules/clock/clock.service';
import { SocketService } from '../src/modules/socket/socket.service';
import { InboxService } from '../src/modules/inbox/inbox.service';
import { InboxMessageType } from '../src/modules/inbox/types/inbox.types';
import { USER_PURGE_STEPS } from '../src/modules/user/user.service';

const DAY = 24 * 60 * 60 * 1000;

describe('Inbox (e2e)', () => {
  let h: E2eHarness;
  let inbox: InboxService;
  let clock: ClockService;
  let emit: jest.SpyInstance;
  let s: GuestSession;
  let userId: string;

  const get = (path: string) =>
    request(h.server).get(path).set(h.authHeader(s.accessToken));
  const post = (path: string, body: object) =>
    request(h.server).post(path).set(h.authHeader(s.accessToken)).send(body);

  const receipt = (ref: string) => ({
    userId,
    type: InboxMessageType.RECEIPT,
    sourceRef: ref,
    template: 'rg_pack',
    vars: {
      credited_rg: 100,
      price: '$0.99',
      receipt_no: ref,
      pack_name: 'Pouch of Gold',
      order_id: ref,
    },
  });
  const support = (ref: string) => ({
    userId,
    type: InboxMessageType.SUPPORT_REPLY,
    sourceRef: ref,
    vars: { ticket_no: '48213' },
    text: { en: 'Resolved.', ar: 'تم الحل.' },
  });

  /** Runs `fn` with the server clock moved by `offsetMs`. */
  async function at<T>(offsetMs: number, fn: () => Promise<T>): Promise<T> {
    const real = Date.now();
    const spy = jest
      .spyOn(clock, 'now')
      .mockImplementation(() => new Date(real + offsetMs));
    try {
      return await fn();
    } finally {
      spy.mockRestore();
    }
  }

  beforeAll(async () => {
    h = await createE2eHarness();
    inbox = h.app.get(InboxService);
    clock = h.app.get(ClockService);
    emit = jest.spyOn(h.app.get(SocketService), 'emitToUser');
    await h.connection.models.InboxMessage.init(); // unique index for the race test
    s = await h.auth('inbox');
    const link = await h.connection
      .collection('userAuthProviders')
      .findOne({ authType: 3, authId: s.authId });
    userId = String(link?.userId);
    h.cleanup.trackUser(userId);
  }, 120000);

  // E2eMongoCleanup removes inbox_messages of the tracked users.
  afterAll(async () => {
    if (h) await closeHarness(h);
  });

  it('needs a signed-in user', async () => {
    expect((await request(h.server).get('/v1/notif/inbox')).status).toBe(401);
  });

  it('keeps a 91-day-old receipt and drops a 91-day-old support reply', async () => {
    await at(-91 * DAY, async () => {
      await inbox.write(receipt('old-receipt'));
      await inbox.write(support('old-reply'));
    });
    const res = await get('/v1/notif/inbox');
    expect(res.status).toBe(200);
    const refs = res.body.data.map(
      (m: { type: string; vars: { receipt_no?: string } }) =>
        `${m.type}:${m.vars.receipt_no ?? ''}`,
    );
    expect(refs).toContain('receipt:old-receipt');
    expect(refs.some((r: string) => r.startsWith('support_reply'))).toBe(false);
    expect(res.body.data[0]).toMatchObject({
      title: 'Purchase delivered',
      retention: 'life',
      expires_at: null,
    });
  });

  it('a retried or racing source event writes one message', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => inbox.write(receipt('race-1'))),
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    const again = await inbox.write(receipt('race-1'));
    expect(again.created).toBe(false);
    const stored = await h.connection
      .collection('inbox_messages')
      .countDocuments({ dedupeKey: 'receipt:race-1' });
    expect(stored).toBe(1);
  });

  it('pushes the unread count over the socket on a new message', async () => {
    emit.mockClear();
    await inbox.write(support('fresh-reply'));
    const unread = (await get('/v1/notif/inbox/unread')).body.data.unread;
    expect(emit).toHaveBeenCalledWith(userId, 'inbox:unread', { unread });
  });

  it('pages newest first with next_cursor', async () => {
    const p1 = await get('/v1/notif/inbox?limit=1');
    expect(p1.body.data).toHaveLength(1);
    expect(typeof p1.body.next_cursor).toBe('string');
    const p2 = await get(
      `/v1/notif/inbox?limit=1&cursor=${p1.body.next_cursor}`,
    );
    expect(p2.body.data[0].id < p1.body.data[0].id).toBe(true);
    expect((await get('/v1/notif/inbox?limit=0')).status).toBe(400);
    expect((await get('/v1/notif/inbox?cursor=nope')).status).toBe(400);
  });

  it('marks read by id, then all, and pushes the new count', async () => {
    const list = await get('/v1/notif/inbox');
    const before = list.body.unread as number;
    expect(before).toBeGreaterThanOrEqual(2);

    emit.mockClear();
    const one = await post('/v1/notif/inbox/read', {
      ids: [list.body.data[0].id],
    });
    expect(one.status).toBe(200);
    expect(one.body.data).toEqual({ updated: 1, unread: before - 1 });
    expect(emit).toHaveBeenCalledWith(userId, 'inbox:unread', {
      unread: before - 1,
    });

    const all = await post('/v1/notif/inbox/read', { all: true });
    expect(all.body.data).toEqual({ updated: before - 1, unread: 0 });
    expect((await get('/v1/notif/inbox/unread')).body.data.unread).toBe(0);
    const reread = await get('/v1/notif/inbox');
    expect(reread.body.data.every((m: { read: boolean }) => m.read)).toBe(true);
  });

  it('rejects a bad mark-read body', async () => {
    for (const body of [
      {},
      { ids: [] },
      { ids: ['x'] },
      { all: true, ids: [userId] },
      { all: 'yes' },
    ]) {
      expect((await post('/v1/notif/inbox/read', body)).status).toBe(400);
    }
  });

  it('the account purge has an inbox step that removes the messages', async () => {
    expect(USER_PURGE_STEPS).toContain('inbox');
    const other = await h.auth('inbox-purge');
    const link = await h.connection
      .collection('userAuthProviders')
      .findOne({ authType: 3, authId: other.authId });
    const otherId = String(link?.userId);
    h.cleanup.trackUser(otherId);
    await inbox.write({ ...receipt('purge-1'), userId: otherId });
    expect(await inbox.deleteByUserId(otherId)).toBe(1);
    expect(await inbox.unreadCount(otherId)).toBe(0);
  });
});
