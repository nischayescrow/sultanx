/**
 * BF14 (AB Testing #19, LY-05) on the full AppModule (Mongo + Redis from
 * .env), FCM spied (the stub: nothing leaves the server):
 * - Campaign Builder picker: GET /v1/admin/notif/experiments;
 * - `exp_id` validation (campaign tests only, matching NT, no split_percent);
 * - an EX-034 NT-010 campaign: each Captain's copy = their LY-05 arm;
 *   `send_log.variant` + push data + delivery events carry it; the global
 *   holdout gets nothing (logged `holdout`); EV-039 once per Captain per
 *   test at the first send (holdout at the same point), also across a
 *   second campaign; paused test → control copy for all, no exposure.
 *
 * The `ab` registry is injected in-process (spy on getActive, like M25's
 * EX-026 e2e): nothing is written to the shared dev `ab` config. The run is
 * limited to this file's Captains and campaigns (segment + due spies).
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=bf14 --testPathIgnorePatterns=prod-live-api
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
import { ServerAnalyticsService } from '../src/modules/analytics/server-analytics.service';
import { AbService, assignUser } from '../src/modules/config/ab.service';
import { RemoteConfigService } from '../src/modules/config/config.service';
import type { AbConfig } from '../src/modules/config/keys/ab.schema';
import {
  FCM_TRANSPORT,
  type FcmMessage,
  type FcmTransport,
} from '../src/modules/notif/fcm/fcm.transport';
import { NotifSchedulerService } from '../src/modules/notif/notif-scheduler.service';
import { CampaignRepository } from '../src/modules/notif/repositories/notif-admin.repositories';

const ROLE = { LIVE_OPS: 2, LEAD: 6 } as const;
type RoleName = keyof typeof ROLE;
const PASSWORD = 'e2e-bf14-pass-1';

const AB = (state: 'running' | 'paused'): AbConfig => ({
  experiments: [
    {
      exp_id: 'EX-034',
      name: 'NT-010 drop copy (e2e)',
      layer: 'LY-05',
      unit: 'user',
      state,
      risk_tier: 'low',
      traffic_bp: 10_000,
      variants: [
        { id: 'A', control: true, weight_bp: 5_000, params: {} },
        { id: 'B', control: false, weight_bp: 5_000, params: {} },
      ],
    },
    {
      exp_id: 'EX-035',
      name: 'NT-023 win-back copy (e2e)',
      layer: 'LY-05',
      unit: 'user',
      state: 'draft',
      risk_tier: 'low',
      traffic_bp: 10_000,
      variants: [
        { id: 'A', control: true, weight_bp: 5_000, params: {} },
        { id: 'B', control: false, weight_bp: 5_000, params: {} },
      ],
    },
  ],
});

describe('BF14 LY-05 campaign tests (e2e)', () => {
  let h: E2eHarness;
  let config: RemoteConfigService;
  let ab: AbService;
  let sendEach: jest.SpyInstance;
  let emitted: Array<{ name: string; userId?: string; params?: Record<string, unknown> }>;
  let abState: 'running' | 'paused' = 'running';
  const staff = {} as Record<RoleName, GuestSession>;
  let armA: GuestSession;
  let armB: GuestSession;
  let gh: GuestSession; // treated as the global holdout (holdoutFor spy)
  const guests: GuestSession[] = [];
  const campaignIds: string[] = [];
  const spies: jest.SpyInstance[] = [];
  let killSwitchOn = true;

  const as = (who: GuestSession) => h.authHeader(who.accessToken);
  const token = (s: GuestSession) => `bf14-${s.mongoId}-${'x'.repeat(24)}`;
  const oid = (id: string) => new Types.ObjectId(id);

  /** A zone where it is ~13:00 now, so quiet hours never hold the send. */
  function dayZone(): { tz_name: string; tz_offset_min: number } {
    let off = 13 - new Date().getUTCHours();
    if (off > 14) off -= 24;
    if (off < -12) off += 24;
    const tz_name = off === 0 ? 'Etc/GMT' : off > 0 ? `Etc/GMT-${off}` : `Etc/GMT+${-off}`;
    return { tz_name, tz_offset_min: off * 60 };
  }

  async function campaign(body: Record<string, unknown>) {
    return request(h.server).post('/v1/admin/campaigns').set(as(staff.LIVE_OPS)).send(body);
  }

  /** Builds, approves and runs one EX-034 campaign now. */
  async function runTestCampaign(name: string): Promise<string> {
    const create = await campaign({
      name,
      nt: 'NT-010',
      variants: ['A', 'B'],
      exp_id: 'EX-034',
      vars: { drop_name: 'Falcon Night', rc_item_count: '3' },
      segment_id: 'SG-01',
      schedule: { mode: 'once', local_time: false, at: new Date(Date.now() + 60_000).toISOString() },
    });
    expect(create.status).toBe(201);
    const id = create.body.data.id as string;
    campaignIds.push(id);
    expect(create.body.data).toMatchObject({ exp_id: 'EX-034', split_percent: null });
    expect((await request(h.server).post(`/v1/admin/campaigns/${id}/submit`).set(as(staff.LIVE_OPS))).status).toBe(200);
    const ok = await request(h.server)
      .post(`/v1/admin/campaigns/${id}/approve`)
      .set(as(staff.LEAD))
      .send({ password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('scheduled');
    const past = new Date(Date.now() - 120_000);
    await h.connection
      .collection('notif_campaigns')
      .updateOne({ _id: oid(id) }, { $set: { nextRunAt: past, 'schedule.at': past.toISOString() } });
    await h.app.get(NotifSchedulerService).runCampaigns();
    return id;
  }

  const logOf = (s: GuestSession, campaignId: string) =>
    h.connection.collection('notif_send_log').findOne({ userId: oid(s.mongoId), campaignId: oid(campaignId) });
  const exposuresOf = async (s: GuestSession) =>
    ((await h.connection.collection('analytics_users').findOne({ userId: oid(s.mongoId) }))?.exposures ?? []).filter(
      (e: { expId: string }) => e.expId === 'EX-034',
    );
  const ev039 = (s: GuestSession) =>
    emitted.filter((e) => e.name === 'experiment_exposure' && e.userId === s.mongoId && e.params?.exp_id === 'EX-034');

  beforeAll(async () => {
    h = await createE2eHarness();
    config = h.app.get(RemoteConfigService);
    ab = h.app.get(AbService);
    const fcm = h.app.get<FcmTransport>(FCM_TRANSPORT);
    expect(fcm.live).toBe(false);
    sendEach = jest.spyOn(fcm, 'sendEach');
    killSwitchOn = (await config.get('notif')).global_enabled && (await config.get('notif')).categories.liveops;

    // The `ab` registry for this file only (in-process).
    const realActive = config.getActive.bind(config);
    spies.push(
      jest.spyOn(config, 'getActive').mockImplementation(((k: string, o?: object) =>
        k === 'ab'
          ? Promise.resolve({ key: 'ab', version: 9_034, payload: AB(abState) })
          : realActive(k as never, o as never)) as never),
    );

    // Captains: one in arm A, one in arm B (real LY-05 hash), one holdout.
    const softLaunch = ab.softLaunch();
    const armOf = (s: GuestSession) =>
      assignUser(AB('running'), 9_034, s.mongoId, { softLaunch }).experiments['EX-034']?.variant ?? null;
    for (let i = 0; i < 16 && !(armA && armB && gh); i++) {
      const s = await h.auth(`bf14-${i}`);
      const arm = armOf(s);
      if (arm === 'A' && !armA) armA = s;
      else if (arm === 'B' && !armB) armB = s;
      else if (!gh) gh = s;
      else continue;
      guests.push(s);
    }
    expect(armA && armB && gh).toBeTruthy();
    const realExp = ab.experimentFor.bind(ab);
    const realHold = ab.holdoutFor.bind(ab);
    spies.push(
      jest.spyOn(ab, 'experimentFor').mockImplementation((u: string, e: string) =>
        u === gh.mongoId ? Promise.resolve(null) : realExp(u, e),
      ),
      jest.spyOn(ab, 'holdoutFor').mockImplementation((u: string, e: string) =>
        u === gh.mongoId ? Promise.resolve(abState === 'running') : realHold(u, e),
      ),
    );

    // One device each, in a daytime zone.
    const zone = dayZone();
    for (const s of guests) {
      const res = await request(h.server)
        .post('/v1/notif/tokens')
        .set(as(s))
        .send({ token: token(s), platform: 'android', app_version: '1.0.0', ...zone });
      expect(res.status).toBe(200);
    }

    // Only this file's Captains and campaigns take part in the runs.
    const scheduler = h.app.get(NotifSchedulerService);
    spies.push(
      jest
        .spyOn(scheduler, 'segmentPage')
        .mockImplementation((_seg: string, after: string | null) =>
          Promise.resolve(after ? [] : guests.map((g) => g.mongoId).sort()),
        ),
    );
    const repo = h.app.get(CampaignRepository);
    const realDue = repo.due.bind(repo);
    spies.push(
      jest
        .spyOn(repo, 'due')
        .mockImplementation(async (now: Date) =>
          (await realDue(now)).filter((c) => campaignIds.includes(String(c._id))),
        ),
    );

    emitted = [];
    spies.push(
      jest.spyOn(h.app.get(ServerAnalyticsService), 'emit').mockImplementation((e) => {
        emitted.push(e as never);
      }),
    );

    const hash = await bcrypt.hash(PASSWORD, 10);
    for (const name of Object.keys(ROLE) as RoleName[]) {
      const s = await h.auth(`bf14-${name.toLowerCase()}`);
      await h.connection.collection('users').updateOne({ _id: oid(s.mongoId) }, { $set: { role: ROLE[name] } });
      await h.connection.collection('userAuthProviders').insertOne({
        userId: oid(s.mongoId),
        authType: 4,
        authId: `${h.cleanup.authIdPrefix}-staff-${name}`,
        metaData: { password: hash },
        isActive: true,
      });
      staff[name] = s;
    }
  }, 300_000);

  afterAll(async () => {
    try {
      for (const s of spies) s.mockRestore();
      const ids = campaignIds.map(oid);
      await h.connection.collection('notif_send_log').deleteMany({ campaignId: { $in: ids } });
      await h.connection.collection('notif_delivery_events').deleteMany({ campaignId: { $in: ids } });
      await h.connection.collection('notif_campaigns').deleteMany({ _id: { $in: ids } });
      await h.connection
        .collection('notif_sched_marks')
        .deleteMany({ key: { $in: campaignIds.map((id) => new RegExp(`^camp:${id}:`)) } });
      const users = [...guests, ...Object.values(staff)].map((s) => oid(s.mongoId));
      await h.connection.collection('analytics_users').deleteMany({ userId: { $in: users } });
      await h.connection.collection('admin_audit_log').deleteMany({ target: { $in: campaignIds.map((id) => `notif:campaign:${id}`) } });
    } finally {
      await closeHarness(h);
    }
  }, 180_000);

  it('picker: EX-034 / EX-035 with their registry entry', async () => {
    const res = await request(h.server).get('/v1/admin/notif/experiments').set(as(staff.LIVE_OPS));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({ exp_id: 'EX-034', nt: 'NT-010', in_registry: true, state: 'running', control: 'A' }),
      expect.objectContaining({ exp_id: 'EX-035', nt: 'NT-023', in_registry: true, state: 'draft' }),
    ]);
  });

  it('exp_id: campaign tests only, on their NT, without split_percent', async () => {
    const base = {
      name: 'bf14 bad',
      nt: 'NT-010',
      variants: ['A', 'B'],
      vars: { drop_name: 'X', rc_item_count: '3' },
      segment_id: 'SG-01',
      schedule: { mode: 'once', local_time: false, at: new Date(Date.now() + 3_600_000).toISOString() },
    };
    const notCampaign = await campaign({ ...base, exp_id: 'EX-036' });
    expect(notCampaign.status).toBe(400);
    expect(notCampaign.body.code).toBe('NOTIF_BAD_EXPERIMENT');
    const wrongNt = await campaign({ ...base, nt: 'NT-023', exp_id: 'EX-034', vars: {} });
    expect(wrongNt.status).toBe(400);
    expect((await campaign({ ...base, exp_id: 'EX-034', split_percent: 50 })).status).toBe(400);
  });

  it('EX-034 campaign: arm copy per Captain, holdout gets nothing, EV-039 at the first send', async () => {
    sendEach.mockClear();
    const id = await runTestCampaign('bf14 drop 1');
    const [a, b, g] = await Promise.all([logOf(armA, id), logOf(armB, id), logOf(gh, id)]);
    expect(a?.variant).toBe('A');
    expect(b?.variant).toBe('B');
    expect(g).toMatchObject({ variant: 'holdout', outcome: 'suppressed', suppressReason: 'holdout' });
    if (!killSwitchOn) {
      // Kill switch off on dev: nothing sent, nobody exposed.
      expect(emitted.filter((e) => e.name === 'experiment_exposure')).toHaveLength(0);
      return;
    }
    expect(a?.outcome).toBe('sent');
    expect(b?.outcome).toBe('sent');
    const view = await request(h.server).get(`/v1/admin/campaigns/${id}`).set(as(staff.LIVE_OPS));
    const copyB = (view.body.data.copies as Array<{ variant: string; body_en: string }>).find((c) => c.variant === 'B')!;
    expect(b?.body).toBe(copyB.body_en.replace('{rc_item_count}', '3').replace('{drop_name}', 'Falcon Night'));
    expect(a?.body).not.toBe(b?.body);
    const msgs = (sendEach.mock.calls as FcmMessage[][][]).flatMap((c) => c[0]);
    expect(msgs.find((m) => m.token === token(armB))?.data).toMatchObject({ variant: 'B', campaign_id: id });
    expect(msgs.find((m) => m.token === token(armA))?.data.variant).toBe('A');
    expect(msgs.find((m) => m.token === token(gh))).toBeUndefined();

    expect(await exposuresOf(armA)).toEqual([expect.objectContaining({ expId: 'EX-034', variant: 'A' })]);
    expect(await exposuresOf(armB)).toEqual([expect.objectContaining({ expId: 'EX-034', variant: 'B' })]);
    expect(await exposuresOf(gh)).toEqual([expect.objectContaining({ expId: 'EX-034', variant: 'holdout' })]);
    expect(ev039(armB)).toEqual([
      expect.objectContaining({ params: { exp_id: 'EX-034', variant: 'B', exposure_n: 1 } }),
    ]);

    // EV-032 / EV-033 server mirror: the delivery event carries the arm.
    const ev = await request(h.server)
      .post('/v1/notif/events')
      .set(as(armB))
      .send({ send_id: String(b!._id), event: 'received' });
    expect(ev.status).toBe(200);
    const row = await h.connection
      .collection('notif_delivery_events')
      .findOne({ sendId: b!._id, event: 'received' });
    expect(row?.variant).toBe('B');
  }, 120_000);

  it('a second test campaign: same arms, still one exposure per Captain', async () => {
    if (!killSwitchOn) return;
    const id = await runTestCampaign('bf14 drop 2');
    expect((await logOf(armA, id))?.variant).toBe('A');
    expect((await logOf(armB, id))?.variant).toBe('B');
    for (const s of [armA, armB, gh]) {
      expect(await exposuresOf(s)).toHaveLength(1);
      expect(ev039(s)).toHaveLength(1);
    }
  }, 120_000);

  it('test paused (kill switch): control copy for everyone, no holdout, no exposure', async () => {
    abState = 'paused';
    const before = emitted.length;
    const id = await runTestCampaign('bf14 drop paused');
    for (const s of [armA, armB, gh]) {
      expect((await logOf(s, id))?.variant).toBe('A');
    }
    expect(emitted.slice(before).filter((e) => e.name === 'experiment_exposure')).toHaveLength(0);
    abState = 'running';
  }, 120_000);
});
