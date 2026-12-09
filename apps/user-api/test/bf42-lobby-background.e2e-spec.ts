/**
 * BF42 · Lobby background (Lobby Config #33–35, ADM-51, LOB-01) on the full
 * app and the dev Mongo:
 * - `GET /config/admin/lobby-backgrounds` lists the 5 backgrounds in the build
 *   (key + name, Desert Plaza default) and what shows now; Captains get 403;
 *   the generic `config/admin/lobby_background/...` routes still resolve;
 * - drafts through the T35 admin API: DESIGN is refused, a key not in the
 *   build, overlapping schedules and an end before the start are refused (400);
 * - LIVE_OPS makes a schedule live (one admin, optional reason):
 *   `/config/client` serves only its key (`lobby_bg_key`, never the schedules)
 *   with a new ETag, the audit row has who, old → new, when and the reason;
 *   rolling back returns the manual background.
 *
 * The `lobby_background` key is live for a few seconds and rolled back; the
 * `config_entries` drafts this spec adds are deleted.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=bf42-lobby-background --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RemoteConfigService } from '../src/modules/config/config.service';

const ROLE = { LIVE_OPS: 2, DESIGN: 3, LEAD: 6 } as const;
type RoleName = keyof typeof ROLE;
const PLAZA = 'lobby_bg_desert_plaza';
const ROAD = 'lobby_bg_desert_road';
const FALCON = 'lobby_bg_night_falcon';

describe('BF42 Lobby background (e2e)', () => {
  let h: E2eHarness;
  let config: RemoteConfigService;
  let player: GuestSession;
  const staff = {} as Record<RoleName, GuestSession>;
  const created: number[] = [];
  let before = 0;

  beforeAll(async () => {
    h = await createE2eHarness();
    config = h.app.get(RemoteConfigService);
    player = await h.auth('bf42-lobby-bg-player');
    for (const name of Object.keys(ROLE) as RoleName[]) {
      const s = await h.auth(`bf42-lobby-bg-${name.toLowerCase()}`);
      await h.connection
        .collection('users')
        .updateOne(
          { _id: new Types.ObjectId(s.mongoId) },
          { $set: { role: ROLE[name] } },
        );
      staff[name] = s;
    }
    before = (await config.getActive('lobby_background', { fresh: true }))
      .version;
  }, 240000);

  afterAll(async () => {
    try {
      const now = await config.getActive('lobby_background', { fresh: true });
      if (before > 0 && now.version !== before) {
        await config
          .activate('lobby_background', before, {
            reason: 'e2e bf42-lobby-background: restore',
          })
          .catch((err: unknown) =>
            console.error(`lobby_background NOT restored to v${before}`, err),
          );
      }
      for (const version of created) {
        await h.connection.collection('config_entries').deleteOne({
          key: 'lobby_background',
          version,
          status: { $ne: 'active' },
        });
      }
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  const as = (name: RoleName | 'PLAYER') =>
    h.authHeader(
      name === 'PLAYER' ? player.accessToken : staff[name].accessToken,
    );

  const draft = (name: RoleName, payload: unknown, reason?: string) =>
    request(h.server)
      .post('/config/admin/lobby_background/drafts')
      .set(as(name))
      .send(reason ? { payload, reason } : { payload });

  let n = 0;
  const schedule = (startMs: number, endMs: number, key = FALCON) => ({
    id: `e2e-${Date.now()}-${++n}`,
    key,
    start_at: new Date(startMs).toISOString(),
    end_at: new Date(endMs).toISOString(),
  });

  it('lists the backgrounds in the build and what shows now; Captains get 403', async () => {
    const res = await request(h.server)
      .get('/config/admin/lobby-backgrounds')
      .set(as('LIVE_OPS'));
    expect(res.status).toBe(200);
    expect(res.body.data.backgrounds).toEqual([
      { key: PLAZA, name: 'Desert Plaza' },
      { key: ROAD, name: 'Desert Road' },
      { key: 'lobby_bg_corniche', name: 'Corniche' },
      { key: 'lobby_bg_desert_crown', name: 'Desert Crown · Royal Circuit' },
      { key: FALCON, name: 'Night Falcon · City of Lights' },
    ]);
    expect(res.body.data.default_key).toBe(PLAZA);
    expect(res.body.data.version).toBe(before);
    expect(res.body.data.live).toMatchObject({ key: PLAZA, source: 'manual' });

    const lead = await request(h.server)
      .get('/config/admin/lobby-backgrounds')
      .set(as('LEAD'));
    expect(lead.status).toBe(200);

    const captain = await request(h.server)
      .get('/config/admin/lobby-backgrounds')
      .set(as('PLAYER'));
    expect(captain.status).toBe(403);

    // the static path does not shadow the generic key routes
    const key = await request(h.server)
      .get('/config/admin/lobby_background')
      .set(as('LIVE_OPS'));
    expect(key.status).toBe(200);
    const history = await request(h.server)
      .get('/config/admin/lobby_background/history?limit=1')
      .set(as('LIVE_OPS'));
    expect(history.status).toBe(200);
  });

  it('refuses DESIGN, a key not in the build and overlapping schedules', async () => {
    const t = Date.now() + 86_400_000;
    const design = await draft('DESIGN', { manual_key: ROAD, schedules: [] });
    expect(design.status).toBe(403);

    const unknown = await draft('LIVE_OPS', {
      manual_key: 'lobby_bg_dune_ascent', // later (Open Items #1)
      schedules: [],
    });
    expect(unknown.status).toBe(400);

    const overlap = await draft('LIVE_OPS', {
      manual_key: PLAZA,
      schedules: [
        schedule(t, t + 3_600_000),
        schedule(t + 1_800_000, t + 7_200_000, 'lobby_bg_desert_crown'),
      ],
    });
    expect(overlap.status).toBe(400);
    expect(JSON.stringify(overlap.body)).toMatch(/cannot overlap/);

    const backwards = await draft('LIVE_OPS', {
      manual_key: PLAZA,
      schedules: [schedule(t + 3_600_000, t)],
    });
    expect(backwards.status).toBe(400);
  });

  it('a live schedule overrides the manual background; rolling back returns it; audited', async () => {
    const etagOf = async () =>
      (await request(h.server).get('/config/client')).headers.etag as string;
    const client = async () =>
      (await request(h.server).get('/config/client')).body.data as {
        lobby_bg_key: string;
        versions: Record<string, number>;
      };

    const start = await client();
    expect(start.lobby_bg_key).toBe(PLAZA);
    expect(JSON.stringify(start)).not.toContain('schedules');
    const etag0 = await etagOf();

    const now = Date.now();
    const live = schedule(now - 60_000, now + 3_600_000);
    const later = schedule(now + 3_600_000, now + 7_200_000, ROAD);
    const reason = `e2e bf42 schedule ${now}`;
    const res = await draft(
      'LIVE_OPS',
      {
        manual_key: ROAD,
        // back to back with the live schedule: allowed
        schedules: [live, later],
      },
      reason,
    );
    expect(res.status).toBe(201);
    const version = res.body.data.version as number;
    created.push(version);
    expect(res.body.data.approval_required).toBeNull(); // one admin (#11)

    const activate = await request(h.server)
      .post(`/config/admin/lobby_background/versions/${version}/activate`)
      .set(as('LIVE_OPS'))
      .send({ reason });
    expect(activate.status).toBe(200);

    const during = await client();
    expect(during.lobby_bg_key).toBe(FALCON);
    expect(JSON.stringify(during)).not.toContain(live.id);
    expect(during.versions.lobby_background).toBe(version);
    expect(await etagOf()).not.toBe(etag0);

    const read = await request(h.server)
      .get('/config/admin/lobby-backgrounds')
      .set(as('LIVE_OPS'));
    expect(read.body.data.live).toEqual({
      key: FALCON,
      source: 'schedule',
      schedule_id: live.id,
      ends_at: live.end_at,
    });
    expect(read.body.data.next).toEqual(later);

    const audit = await h.connection
      .collection('admin_audit_log')
      .findOne(
        { target: 'config:lobby_background', reason, 'after.version': version },
        { sort: { _id: -1 } },
      );
    expect(audit).toBeTruthy();
    expect(String(audit?.actorId)).toBe(staff.LIVE_OPS.mongoId);
    expect(audit?.before).toMatchObject({ version: before });
    expect(audit?.after).toMatchObject({
      version,
      payload: { manual_key: ROAD, schedules: [live, later] },
    });
    expect(audit?.at).toBeInstanceOf(Date);

    // No reason is fine (optional, #10); rolling back = the manual background.
    const back = await request(h.server)
      .post('/config/admin/lobby_background/rollback')
      .set(as('LIVE_OPS'))
      .send({ version: before });
    expect(back.status).toBe(200);
    expect((await client()).lobby_bg_key).toBe(PLAZA);
  });
});
