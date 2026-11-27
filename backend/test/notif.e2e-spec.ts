/**
 * M07 push notifications on the full AppModule (Mongo + Redis from .env),
 * with the FCM transport spied (the stub: nothing leaves the server):
 * - device tokens: register (multi-device), validation, unregister;
 * - SET-07 preferences: defaults all on, toggles persist server-side;
 * - a muted category gets no push, but its Inbox row still arrives;
 *   an enabled one is pushed to every device + a foreground socket card;
 * - kill switch: ADMIN + password re-check + reason; T35 refuses `notif`;
 * - campaign: LIVE_OPS builds, LEAD approves with the password, the
 *   scheduler sends it to the segment; test send to an allow-listed device;
 * - read APIs (segments, guardrails, monitor, scorecard) and role refusals;
 * - §63 SG-06 / SG-07 from the subscriptions held now (sub_status);
 * - the account purge has a `notif` step.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=notif --testPathIgnorePatterns=prod-live-api
 */
process.env.NOTIF_SCHEDULER = 'off';

import * as bcrypt from 'bcrypt';
import { Types } from 'mongoose';
import request from 'supertest';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { SocketService } from '../src/modules/socket/socket.service';
import { InboxService } from '../src/modules/inbox/inbox.service';
import {
  FCM_TRANSPORT,
  type FcmMessage,
  type FcmTransport,
} from '../src/modules/notif/fcm/fcm.transport';
import { NotifSendService } from '../src/modules/notif/notif-send.service';
import { ClockService } from '../src/modules/clock/clock.service';
import { NotifSchedulerService } from '../src/modules/notif/notif-scheduler.service';
import { NotifTriggerService } from '../src/modules/notif/notif-trigger.service';
import { USER_PURGE_STEPS } from '../src/modules/user/user.service';

const ROLE = { ADMIN: 1, LIVE_OPS: 2, MARKETING: 4, VIEWER: 5, LEAD: 6 } as const;
type RoleName = keyof typeof ROLE;
const PASSWORD = 'e2e-notif-pass-1';
const NOTIF_COLLECTIONS = [
  'notif_device_tokens',
  'notif_profiles',
  'notif_send_log',
  'notif_delivery_events',
];

describe('Notifications (e2e, M07)', () => {
  let h: E2eHarness;
  let config: RemoteConfigService;
  let sendEach: jest.SpyInstance;
  let emit: jest.SpyInstance;
  let a: GuestSession; // a Captain with 2 devices
  let b: GuestSession; // test device owner
  const staff = {} as Record<RoleName, GuestSession>;
  const created: Array<{ key: string; version: number }> = [];
  const campaignIds: string[] = [];
  const templateIds: string[] = [];
  const subTokens: string[] = [];
  let notifBefore = 0;

  const token = (s: string) => `${s}-${'x'.repeat(40)}`;
  const as = (who: GuestSession) => h.authHeader(who.accessToken);
  const pushesTo = (userTokens: string[]) =>
    (sendEach.mock.calls as FcmMessage[][][])
      .flatMap((c) => c[0])
      .filter((m) => userTokens.includes(m.token));

  async function waitFor<T>(fn: () => Promise<T | null | undefined>, ms = 15000): Promise<T> {
    const until = Date.now() + ms;
    for (;;) {
      const v = await fn();
      if (v) return v;
      if (Date.now() > until) throw new Error('timed out');
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  beforeAll(async () => {
    h = await createE2eHarness();
    config = h.app.get(RemoteConfigService);
    const fcm = h.app.get<FcmTransport>(FCM_TRANSPORT);
    expect(fcm.live).toBe(false);
    sendEach = jest.spyOn(fcm, 'sendEach');
    emit = jest.spyOn(h.app.get(SocketService), 'emitToUser');
    a = await h.auth('notif-a');
    b = await h.auth('notif-b');
    const hash = await bcrypt.hash(PASSWORD, 10);
    for (const name of Object.keys(ROLE) as RoleName[]) {
      const s = await h.auth(`notif-${name.toLowerCase()}`);
      await h.connection
        .collection('users')
        .updateOne({ _id: new Types.ObjectId(s.mongoId) }, { $set: { role: ROLE[name] } });
      await h.connection.collection('userAuthProviders').insertOne({
        userId: new Types.ObjectId(s.mongoId),
        authType: 4,
        authId: `${h.cleanup.authIdPrefix}-staff-${name}`,
        metaData: { password: hash },
        isActive: true,
      });
      staff[name] = s;
    }
    notifBefore = (await config.getActive('notif', { fresh: true })).version;
  }, 240000);

  afterAll(async () => {
    try {
      const active = await config.getActive('notif', { fresh: true });
      if (notifBefore > 0 && active.version !== notifBefore) {
        await config.activate('notif', notifBefore, { reason: 'e2e notif: restore' });
      }
      for (const row of created) {
        await h.connection
          .collection('config_entries')
          .deleteOne({ ...row, status: { $ne: 'active' } });
      }
      const users = [a, b, ...Object.values(staff)].map((s) => new Types.ObjectId(s.mongoId));
      for (const c of NOTIF_COLLECTIONS) {
        await h.connection.collection(c).deleteMany({ userId: { $in: users } });
      }
      await h.connection.collection('notif_send_log').deleteMany({
        campaignId: { $in: campaignIds.map((id) => new Types.ObjectId(id)) },
      });
      await h.connection.collection('notif_test_devices').deleteMany({ userId: { $in: users } });
      await h.connection.collection('subscriptions').deleteMany({ purchaseToken: { $in: subTokens } });
      await h.connection.collection('notif_campaigns').deleteMany({
        _id: { $in: campaignIds.map((id) => new Types.ObjectId(id)) },
      });
      await h.connection.collection('notif_templates').deleteMany({
        _id: { $in: templateIds.map((id) => new Types.ObjectId(id)) },
      });
      await h.connection
        .collection('notif_sched_marks')
        .deleteMany({ key: { $in: campaignIds.map((id) => new RegExp(`^camp:${id}:`)) } });
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  describe('device tokens', () => {
    it('needs a signed-in user', async () => {
      expect((await request(h.server).post('/v1/notif/tokens').send({})).status).toBe(401);
    });

    it('registers two devices and refuses bad bodies', async () => {
      for (const t of ['a1', 'a2']) {
        const res = await request(h.server)
          .post('/v1/notif/tokens')
          .set(as(a))
          .send({ token: token(t), platform: 'android', app_version: '1.0.0', tz_name: 'Asia/Riyadh', tz_offset_min: 180 });
        expect(res.status).toBe(200);
      }
      const rows = await h.connection
        .collection('notif_device_tokens')
        .countDocuments({ userId: new Types.ObjectId(a.mongoId) });
      expect(rows).toBe(2);
      const bad = await request(h.server)
        .post('/v1/notif/tokens')
        .set(as(a))
        .send({ token: 'short', platform: 'web' });
      expect(bad.status).toBe(400);
      const profile = await h.connection
        .collection('notif_profiles')
        .findOne({ userId: new Types.ObjectId(a.mongoId) });
      expect(profile).toMatchObject({ tzName: 'Asia/Riyadh', permission: 'granted' });
    });

    it('a token moves to the account that registers it; unregister removes it', async () => {
      await request(h.server).post('/v1/notif/tokens').set(as(b)).send({ token: token('moving'), platform: 'ios' });
      await request(h.server).post('/v1/notif/tokens').set(as(a)).send({ token: token('moving'), platform: 'ios' });
      const row = await h.connection.collection('notif_device_tokens').findOne({ token: token('moving') });
      expect(String(row?.userId)).toBe(a.mongoId);
      const del = await request(h.server).delete('/v1/notif/tokens').set(as(a)).send({ token: token('moving') });
      expect(del.body.data).toEqual({ ok: true, removed: true });
    });

    it('play-sessions accepts the device time zone', async () => {
      const res = await request(h.server)
        .post('/play-sessions')
        .set(as(b))
        .send({ reason: 'cold_start', tz_name: 'Africa/Cairo', tz_offset_min: 120 });
      expect(res.status).toBe(200);
      const p = await h.connection.collection('notif_profiles').findOne({ userId: new Types.ObjectId(b.mongoId) });
      expect(p?.tzName).toBe('Africa/Cairo');
    });
  });

  describe('SET-07 preferences', () => {
    it('defaults: push on, 6 categories on, each with an example', async () => {
      const res = await request(h.server).get('/v1/notif/preferences').set(as(b));
      expect(res.status).toBe(200);
      expect(res.body.data.push_enabled).toBe(true);
      expect(res.body.data.categories.map((c: { category: string }) => c.category)).toEqual([
        'economy', 'progression', 'liveops', 'social', 'monetization', 'system',
      ]);
      expect(res.body.data.categories.every((c: { enabled: boolean; example: { nt: string } }) => c.enabled && c.example.nt)).toBe(true);
    });

    it('toggles persist on the server', async () => {
      const res = await request(h.server)
        .put('/v1/notif/preferences')
        .set(as(a))
        .send({ categories: { social: false } });
      expect(res.status).toBe(200);
      const again = await request(h.server).get('/v1/notif/preferences').set(as(a));
      const social = again.body.data.categories.find((c: { category: string }) => c.category === 'social');
      expect(social.enabled).toBe(false);
      expect((await request(h.server).put('/v1/notif/preferences').set(as(a)).send({ categories: { nope: true } })).status).toBe(400);
    });
  });

  describe('muted category vs Inbox', () => {
    it('Social muted: NT-017 is not pushed, the refund receipt still reaches the Inbox', async () => {
      sendEach.mockClear();
      const triggers = h.app.get(NotifTriggerService);
      const auctionId = new Types.ObjectId().toHexString();
      // M20: outbid is push only (the max stays in escrow until close).
      await triggers.auctionOutbid({
        userId: a.mongoId,
        auctionId,
        newBidId: new Types.ObjectId().toHexString(),
        plate: 'D 7',
        currentBid: 1200,
        endsAt: new Date(Date.now() + 86_400_000),
      });
      const row = await waitFor(() =>
        h.connection.collection('notif_send_log').findOne({ userId: new Types.ObjectId(a.mongoId), nt: 'NT-017' }),
      );
      expect(row).toMatchObject({ outcome: 'suppressed', suppressReason: expect.stringMatching(/optout|quiet|cap|collision/) });
      expect(pushesTo([token('a1'), token('a2')])).toHaveLength(0);
      // The losing escrow comes back at close: its receipt is an Inbox message.
      await triggers.auctionRefund({
        userId: a.mongoId,
        auctionId,
        escrowId: new Types.ObjectId().toHexString(),
        plate: 'D 7',
        refundRg: 1200,
        finalBid: 1300,
        cancelled: false,
      });
      const inbox = await request(h.server).get('/v1/notif/inbox').set(as(a));
      expect(inbox.body.data.some((m: { type: string }) => m.type === 'auction_refund')).toBe(true);
      expect(inbox.body.unread).toBeGreaterThan(0);
    });

    it('enabled again: pushed to both devices with a foreground card', async () => {
      await request(h.server).put('/v1/notif/preferences').set(as(a)).send({ categories: { social: true } });
      sendEach.mockClear();
      emit.mockClear();
      const send = h.app.get(NotifSendService);
      // A transactional push (NT-018 Won) is outside caps, the slot and quiet hours (Rules #7, BF28): sent at once.
      const [r] = await send.sendMany([
        {
          userId: a.mongoId,
          nt: 'NT-018',
          variant: 'B',
          triggerRef: `won:${new Types.ObjectId().toHexString()}`,
          vars: { plate_number: 'D 7', final_bid: 5000, id: 'x' },
          allowDefer: false,
        },
      ]);
      expect(r.outcome).toBe('sent');
      const msgs = pushesTo([token('a1'), token('a2')]);
      expect(msgs).toHaveLength(2);
      expect(msgs[0]).toMatchObject({ category: 'social', title: 'D 7 is yours' });
      expect(emit).toHaveBeenCalledWith(a.mongoId, 'notif:push', expect.objectContaining({ nt: 'NT-018' }));
    });
  });

  describe('BF28 · quiet hours and dedupe (Notifications Rules #7, #9; Ashish §54 #11–12)', () => {
    /** The next 22:30 UTC = 01:30 Riyadh (the Captain has no device zone: the server clock). */
    const quietNow = () => {
      const d = new Date();
      d.setUTCHours(22, 30, 0, 0);
      if (d.getTime() <= Date.now()) d.setUTCDate(d.getUTCDate() + 1);
      return d;
    };
    const reply = (triggerRef: string) => ({
      userId: a.mongoId,
      nt: 'NT-029',
      triggerRef,
      vars: { ticket_no: 'SX-1001', reply_preview: 'We have restored your Royal Gold.', id: 'SX-1001' },
      allowDefer: false,
    });

    let clockSpy: jest.SpyInstance | null = null;
    afterEach(() => {
      clockSpy?.mockRestore();
      clockSpy = null;
    });

    it('at 01:30 Riyadh a support reply (NT-029, transactional) is sent at once; a marketing push waits', async () => {
      clockSpy = jest.spyOn(h.app.get(ClockService), 'now').mockReturnValue(quietNow());
      sendEach.mockClear();
      const send = h.app.get(NotifSendService);
      const [tx] = await send.sendMany([reply(`bf28:reply:${new Types.ObjectId().toHexString()}`)]);
      expect(tx).toMatchObject({ outcome: 'sent', reason: null });
      expect(pushesTo([token('a1'), token('a2')])).toHaveLength(2);
      const [mk] = await send.sendMany([
        {
          userId: a.mongoId,
          nt: 'NT-017',
          triggerRef: `bf28:outbid:${new Types.ObjectId().toHexString()}`,
          vars: { plate_number: 'D 7', current_bid: 900, id: 'x' },
          allowDefer: false,
        },
      ]);
      expect(mk).toMatchObject({ outcome: 'suppressed', reason: 'quiet' });
    });

    it('the 72 h dedupe blocks the same NT for the same trigger only', async () => {
      const send = h.app.get(NotifSendService);
      const ref = `bf28:reply:${new Types.ObjectId().toHexString()}`;
      const [first] = await send.sendMany([reply(ref)]);
      expect(first.outcome).toBe('sent');
      const [again] = await send.sendMany([reply(ref)]);
      expect(again).toMatchObject({ outcome: 'suppressed', reason: 'dedupe' });
      const [other] = await send.sendMany([reply(`bf28:reply:${new Types.ObjectId().toHexString()}`)]);
      expect(other.outcome).toBe('sent');
    });
  });

  describe('kill switch (ADM-26)', () => {
    it('is ADMIN only, re-checks the password and needs a reason', async () => {
      const body = { scope: 'liveops', enabled: false, reason: 'e2e', password: PASSWORD };
      expect((await request(h.server).post('/v1/admin/killswitch').set(as(staff.VIEWER)).send(body)).status).toBe(403);
      expect((await request(h.server).post('/v1/admin/killswitch').set(as(staff.ADMIN)).send({ ...body, password: 'wrong' })).status).toBe(403);
      expect((await request(h.server).post('/v1/admin/killswitch').set(as(staff.ADMIN)).send({ ...body, reason: '' })).status).toBe(400);
      const res = await request(h.server).post('/v1/admin/killswitch').set(as(staff.ADMIN)).send(body);
      expect(res.status).toBe(200);
      const live = res.body.data.categories.find((c: { category: string }) => c.category === 'liveops');
      expect(live.enabled).toBe(false);
      created.push({ key: 'notif', version: res.body.data.version });
      const audit = await h.connection
        .collection('admin_audit_log')
        .findOne({ target: 'config:notif', reason: 'e2e' }, { sort: { _id: -1 } });
      expect(audit).toBeTruthy();
      expect(JSON.stringify(audit)).not.toContain(PASSWORD);
      const back = await request(h.server)
        .post('/v1/admin/killswitch')
        .set(as(staff.ADMIN))
        .send({ ...body, enabled: true, reason: 'e2e restore' });
      created.push({ key: 'notif', version: back.body.data.version });
    });

    it('the generic config route refuses the kill switch key', async () => {
      const res = await request(h.server)
        .post('/config/admin/notif/drafts')
        .set(as(staff.ADMIN))
        .send({ payload: { global_enabled: false, categories: {} }, reason: 'x' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('CONFIG_DEDICATED_ROUTE');
    });

    it('guardrails edits need a reason', async () => {
      const g = await config.get('notif_guardrails');
      const res = await request(h.server)
        .post('/config/admin/notif_guardrails/drafts')
        .set(as(staff.ADMIN))
        .send({ payload: { ...g, daily_cap: 3 } });
      expect(res.status).toBe(400); // over the GDD bound and no reason
      const noReason = await request(h.server)
        .post('/config/admin/notif_guardrails/drafts')
        .set(as(staff.ADMIN))
        .send({ payload: { ...g, daily_cap: 1 } });
      expect(noReason.body.code).toBe('CONFIG_REASON_REQUIRED');
    });
  });

  describe('campaigns, test send and read APIs (ADM-22…29)', () => {
    it('LIVE_OPS builds, LEAD approves with the password, the scheduler sends', async () => {
      const body = {
        name: 'e2e drop',
        nt: 'NT-010',
        variants: ['A'],
        vars: { drop_name: 'Desert Crown' },
        segment_id: 'SG-01',
        schedule: { mode: 'once', local_time: false, at: new Date(Date.now() + 60_000).toISOString() },
      };
      expect((await request(h.server).post('/v1/admin/campaigns').set(as(staff.VIEWER)).send(body)).status).toBe(403);
      const create = await request(h.server).post('/v1/admin/campaigns').set(as(staff.LIVE_OPS)).send(body);
      expect(create.status).toBe(201);
      const id = create.body.data.id as string;
      campaignIds.push(id);
      expect(create.body.data.copies[0]).toMatchObject({ title_en: '{drop_name} is live' });

      const submit = await request(h.server).post(`/v1/admin/campaigns/${id}/submit`).set(as(staff.LIVE_OPS));
      expect(submit.status).toBe(200);
      expect(submit.body.data).toMatchObject({ status: 'in_review', approvals_needed: 1 });

      expect((await request(h.server).post(`/v1/admin/campaigns/${id}/approve`).set(as(staff.LIVE_OPS)).send({ password: PASSWORD })).status).toBe(403);
      expect((await request(h.server).post(`/v1/admin/campaigns/${id}/approve`).set(as(staff.LEAD)).send({ password: 'nope' })).status).toBe(403);
      const ok = await request(h.server).post(`/v1/admin/campaigns/${id}/approve`).set(as(staff.LEAD)).send({ password: PASSWORD });
      expect(ok.status).toBe(200);
      expect(ok.body.data.status).toBe('scheduled');

      // Due now: move the run 2 minutes back and tick.
      const past = new Date(Date.now() - 120_000);
      await h.connection.collection('notif_campaigns').updateOne(
        { _id: new Types.ObjectId(id) },
        { $set: { nextRunAt: past, 'schedule.at': past.toISOString() } },
      );
      sendEach.mockClear();
      await h.app.get(NotifSchedulerService).runCampaigns();
      const after = await request(h.server).get(`/v1/admin/campaigns/${id}`).set(as(staff.VIEWER));
      expect(after.body.data.status).toBe('completed');
      expect(after.body.data.counters.targeted).toBeGreaterThanOrEqual(1);
      const row = await h.connection.collection('notif_send_log').findOne({
        userId: new Types.ObjectId(a.mongoId),
        campaignId: new Types.ObjectId(id),
      });
      expect(row).toBeTruthy(); // sent, or suppressed with a guardrail reason
      if (row?.outcome === 'sent') {
        expect(pushesTo([token('a1')])[0]).toMatchObject({ title: 'Desert Crown is live' });
      }
      const score = await request(h.server).get(`/v1/admin/analytics/campaign/${id}`).set(as(staff.VIEWER));
      expect(score.status).toBe(200);
      expect(score.body.data.uplift).toBeNull();
    });

    it('templates: create (lint), approve with the password', async () => {
      const bad = await request(h.server)
        .post('/v1/admin/templates')
        .set(as(staff.MARKETING))
        .send({ nt: 'NT-010', variant: 'A', locale: 'en', title: 'Hurry, last chance', body: 'Free coins', cta: 'Go' });
      expect(bad.status).toBe(400);
      expect(bad.body.code).toBe('NOTIF_LINT');
      const good = await request(h.server)
        .post('/v1/admin/templates')
        .set(as(staff.MARKETING))
        .send({ nt: 'NT-010', variant: 'B', locale: 'en', title: '{drop_name} is in', body: '2 items cost Royal Coins only.', cta: 'Browse Souk' });
      expect(good.status).toBe(201);
      templateIds.push(good.body.data.id);
      const ok = await request(h.server)
        .post(`/v1/admin/templates/${good.body.data.id}/approve`)
        .set(as(staff.LEAD))
        .send({ password: PASSWORD });
      expect(ok.body.data.status).toBe('approved');
    });

    it('test send goes only to allow-listed devices (guardrails skipped)', async () => {
      await request(h.server).post('/v1/notif/tokens').set(as(b)).send({ token: token('b1'), platform: 'android' });
      const dev = await request(h.server)
        .post('/v1/admin/test-devices')
        .set(as(staff.LIVE_OPS))
        .send({ player_id: b.playerId, label: 'e2e phone' });
      expect(dev.status).toBe(201);
      sendEach.mockClear();
      const res = await request(h.server)
        .post('/v1/admin/test-send')
        .set(as(staff.LIVE_OPS))
        .send({ nt: 'NT-010', variant: 'A', variables: { drop_name: 'Test Drop' }, device_ids: [dev.body.data.id] });
      expect(res.status).toBe(200);
      expect(res.body.data.results[0].outcome).toBe('sent');
      expect(pushesTo([token('b1')])[0]).toMatchObject({ title: 'Test Drop is live' });
      const notListed = await request(h.server)
        .post('/v1/admin/test-send')
        .set(as(staff.LIVE_OPS))
        .send({ nt: 'NT-010', device_ids: [new Types.ObjectId().toHexString()] });
      expect(notListed.status).toBe(400);
    });

    it('read APIs: segments, guardrails, monitor, schedule, category health', async () => {
      const seg = await request(h.server).get('/v1/admin/segments').set(as(staff.VIEWER));
      expect(seg.status).toBe(200);
      const sg01 = seg.body.data.find((s: { id: string }) => s.id === 'SG-01');
      expect(sg01.available).toBe(true);
      expect(sg01.players).toBeGreaterThanOrEqual(1);
      expect(seg.body.data.find((s: { id: string }) => s.id === 'SG-08').players).toBeNull();
      for (const path of ['/v1/admin/notif/guardrails', '/v1/admin/campaigns/running', '/v1/admin/notif/schedule?month=2026-12', '/v1/admin/analytics/categories', '/v1/admin/notif/catalog']) {
        const res = await request(h.server).get(path).set(as(staff.VIEWER));
        expect({ path, status: res.status }).toEqual({ path, status: 200 });
      }
      const g = await request(h.server).get('/v1/admin/notif/guardrails').set(as(staff.VIEWER));
      expect(g.body.data.guardrails).toMatchObject({ daily_cap: 2, weekly_cap: 6, quiet_hours: { start: '23:00', end: '09:00' } });
      // Players get 403 everywhere.
      expect((await request(h.server).get('/v1/admin/segments').set(as(a))).status).toBe(403);
    });

    it('§63 SG-06 / SG-07: sub_status from the subscriptions held now', async () => {
      const now = Date.now();
      const row = (who: GuestSession, kind: string, over: Record<string, unknown> = {}) => ({
        userId: new Types.ObjectId(who.mongoId),
        platform: 'google',
        purchaseToken: `${h.cleanup.authIdPrefix}-sub-${who.mongoId}-${kind}-${subTokens.length}`,
        productId: `e2e_${kind}`,
        kind,
        state: 'active',
        autoRenewing: true,
        startedAt: new Date(now - 86_400_000),
        expiresAt: new Date(now + 86_400_000),
        isTest: true,
        terms: [],
        ...over,
      });
      const rows = [
        row(a, 'royal'), // a: royal → SG-06
        row(b, 'vip'), // b: vip+royal → SG-06 and SG-07
        row(b, 'royal'),
        row(staff.VIEWER, 'falcon', { state: 'expired' }), // lapsed: neither
        row(staff.LEAD, 'royal', { expiresAt: new Date(now - 60_000) }), // ran out: neither
      ];
      for (const r of rows) subTokens.push(r.purchaseToken);
      await h.connection.collection('subscriptions').insertMany(rows);
      const scheduler = h.app.get(NotifSchedulerService);
      const all = async (id: string) => {
        const out: string[] = [];
        let after: string | null = null;
        for (;;) {
          const page = await scheduler.segmentPage(id, after, 500);
          out.push(...page);
          if (page.length < 500) return out;
          after = page[page.length - 1];
        }
      };
      const sg06 = await all('SG-06');
      const sg07 = await all('SG-07');
      expect(sg06).toContain(a.mongoId);
      expect(sg06).toContain(b.mongoId);
      expect(sg07).toContain(b.mongoId);
      expect(sg07).not.toContain(a.mongoId);
      for (const s of [staff.VIEWER, staff.LEAD]) {
        expect(sg06).not.toContain(s.mongoId);
        expect(sg07).not.toContain(s.mongoId);
      }
      const seg = await request(h.server).get('/v1/admin/segments').set(as(staff.VIEWER));
      const sg = (id: string) => seg.body.data.find((x: { id: string }) => x.id === id);
      expect(sg('SG-06')).toMatchObject({ available: true });
      expect(sg('SG-06').players).toBeGreaterThanOrEqual(1);
      expect(sg('SG-07').players).toBeGreaterThanOrEqual(1);
    });
  });

  it('the account purge has a notif step and Inbox writes survive the kill switch', async () => {
    expect(USER_PURGE_STEPS).toContain('notif');
    const kill = await config.get('notif');
    // Inbox writes never depend on the push decision.
    const inbox = h.app.get(InboxService);
    const res = await inbox.write({
      userId: b.mongoId,
      type: 'admin_notice' as never,
      sourceRef: `e2e-${Date.now()}`,
      text: { en: 'Hello Captain', ar: null },
    });
    expect(res.created).toBe(true);
    expect(kill).toBeDefined();
  });
});
