/**
 * M12 Settings and account management (stage B) against the development
 * Mongo and Redis:
 * - SET-04/05/12: GET/PATCH /settings defaults, mapping and validation;
 * - BF44 / BF54 SET-06: hudLayout (v2, one layout per mode) whole-object
 *   validation, v1 copy to every mode and newest-wins saves;
 * - SET-10a/b: link conflict, already linked, unlink blocked, not linked;
 *   a guest who links never sees APP-11 again;
 * - SET-11b: Delete schedules the account deletion;
 * - SET-14: data export request -> job -> DATA_EXPORT_READY Inbox row ->
 *   owner-only download;
 * - G03 carry-in: account deletion clears the new per-account state and every
 *   Redis key with the user id; Match History is anonymised and the ledger
 *   kept (Legal Rule 3).
 * Guests are `pc2_m12-*`; their rows (and this run's raw rows) are removed
 * afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m12-settings --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { AuthService } from '../src/modules/auth/auth.service';
import { DataExportService } from '../src/modules/settings/data-export.service';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { ANONYMISED_CAPTAIN_NAME } from '../src/modules/config/keys/account-privacy.schema';
import { UserService } from '../src/modules/user/user.service';
import { AuthType } from '../src/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { InboxMessageType } from '../src/modules/inbox/types/inbox.types';
import { DeleteAccReqStatus } from '../src/modules/delete-acc-req/schema/delete-acc-req.schema';

describe('M12 Settings / link codes / data export / purge (e2e)', () => {
  let h: E2eHarness;
  let googleSub: string;
  const rawRows: { collection: string; id: Types.ObjectId }[] = [];

  beforeAll(async () => {
    h = await createE2eHarness();
    googleSub = `pc2-m12-google-${h.cleanup.runId}`;
    jest
      .spyOn(
        h.app.get(AuthService) as unknown as {
          getUserDataGoogle: (code: string) => Promise<{ sub: string }>;
        },
        'getUserDataGoogle',
      )
      .mockImplementation(async (code: string) => ({
        sub: `${googleSub}-${code}`,
      }));
  }, 120000);

  afterAll(async () => {
    const ids = h.cleanup.getUserIds().map((id) => new Types.ObjectId(id));
    await h.connection
      .collection('data_exports')
      .deleteMany({ userId: { $in: ids } });
    for (const r of rawRows) {
      await h.connection.collection(r.collection).deleteOne({ _id: r.id });
    }
    await closeHarness(h);
  }, 120000);

  const as = (s: GuestSession) => h.authHeader(s.accessToken);

  describe('GET / PATCH /settings (SET-04, SET-05, SET-06, SET-12)', () => {
    let s: GuestSession;
    beforeAll(async () => {
      s = await h.auth('pc2_m12-settings');
    });

    it('new account reads the Settings Defaults (sensitivity 5, HUD layout Default, viewer lists On)', async () => {
      const res = await request(h.server).get('/settings').set(as(s));
      expect(res.status).toBe(200);
      expect(res.body.data.audio).toEqual({
        master: 100,
        music: 75,
        sfx: 90,
        voice: 85,
      });
      expect(res.body.data.controls).toEqual({
        steering: 'tap_buttons',
        sensitivity: 5,
      });
      expect(res.body.data.hudLayout).toBeNull();
      expect(res.body.data.account).toEqual({ sign_in_methods: ['guest'] });
      const doc = await h.connection
        .collection('gameSetting')
        .findOne({ userId: new Types.ObjectId(s.mongoId) });
      expect(doc?.controls).toMatchObject({ steeringSensitivity: 5 });
      expect(doc?.controls).not.toHaveProperty('driftButtonSide');
      // Legal Rule 7: On unless the account_privacy override says otherwise.
      const cfg = await h.app.get(RemoteConfigService).get('account_privacy');
      expect(res.body.data.privacy).toEqual({
        appear_in_viewer_lists: cfg.viewer_list_default ?? true,
        source: 'config_default',
      });
    });

    it('PATCH stores on the game-setting doc and returns the full view', async () => {
      const res = await request(h.server)
        .patch('/settings')
        .set(as(s))
        .send({
          audio: { voice: 40 },
          controls: {
            steering: 'steering_wheel',
            sensitivity: 7,
          },
          privacy: { appear_in_viewer_lists: false },
        });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        audio: { master: 100, voice: 40 },
        controls: {
          steering: 'steering_wheel',
          sensitivity: 7,
        },
        privacy: { appear_in_viewer_lists: false, source: 'captain' },
      });

      const doc = await h.connection
        .collection('gameSetting')
        .findOne({ userId: new Types.ObjectId(s.mongoId) });
      expect(doc?.controls).toMatchObject({
        gameControlType: 1,
        steeringSensitivity: 7,
      });
      expect(doc?.sound?.voice).toBe(40);
      expect(doc?.privacy?.appearInViewerLists).toBe(false);
    });

    it.each([
      [{ controls: { sensitivity: 11 } }],
      [{ controls: { sensitivity: 0 } }],
      // BF44: the drift button side is gone (MIRROR in SET-06 replaced it)
      [{ controls: { drift_button: 'left' } }],
      [{ controls: { steering: 'tilt' } }],
      [{ audio: { master: 101 } }],
      [{ privacy: { appear_in_viewer_lists: 'yes' } }],
      [{ graphics: { quality: 'high' } }],
    ])('rejects %j with 400', async (body) => {
      const res = await request(h.server)
        .patch('/settings')
        .set(as(s))
        .send(body);
      expect(res.status).toBe(400);
    });

    type Item = {
      id: string;
      anchor: string;
      x: number;
      y: number;
      scale: number;
      opacity: number;
    };
    /** BF54 v2: one layout per mode (Elimination + Drift Club sent). */
    const hud = (updatedAt: string, gasScale: number) => ({
      hudLayout: {
        version: 2,
        updatedAt,
        modes: {
          elimination: {
            mirror: false,
            items: [
              {
                id: 'gas',
                anchor: 'BR',
                x: 195,
                y: 201,
                scale: gasScale,
                opacity: 0.8,
              },
              {
                id: 'handbrake',
                anchor: 'BR',
                x: 540.5,
                y: 338.5,
                scale: 1,
                opacity: 1,
              },
              {
                id: 'standings',
                anchor: 'TR',
                x: 280,
                y: 580.5,
                scale: 1.15,
                opacity: 1,
              },
            ] as Item[],
          },
          driftClub: {
            mirror: true,
            items: [
              {
                id: 'exitCar',
                anchor: 'BL',
                x: 195,
                y: 470,
                scale: 0.85,
                opacity: 1,
              },
            ] as Item[],
          },
        },
      },
    });

    it('BF54: PATCH hudLayout v2 stores every mode; GET returns it', async () => {
      const res = await request(h.server)
        .patch('/settings')
        .set(as(s))
        .send(hud('2026-12-01T10:00:00.000Z', 1.1));
      expect(res.status).toBe(200);
      expect(res.body.data.hudLayout).toEqual(
        hud('2026-12-01T10:00:00.000Z', 1.1).hudLayout,
      );
      const get = await request(h.server).get('/settings').set(as(s));
      expect(get.body.data.hudLayout.modes.elimination.items).toHaveLength(3);
      expect(get.body.data.hudLayout.modes.duel).toBeUndefined();
      const doc = await h.connection
        .collection('gameSetting')
        .findOne({ userId: new Types.ObjectId(s.mongoId) });
      expect(doc?.hudLayout?.version).toBe(2);
      expect(doc?.hudLayout?.updatedAt).toEqual(
        new Date('2026-12-01T10:00:00.000Z'),
      );
    });

    it('BF44: an older copy does not replace a newer one (newest wins)', async () => {
      const res = await request(h.server)
        .patch('/settings')
        .set(as(s))
        .send(hud('2026-11-30T10:00:00.000Z', 1.3));
      expect(res.status).toBe(200);
      expect(res.body.data.hudLayout.updatedAt).toBe(
        '2026-12-01T10:00:00.000Z',
      );
      expect(
        res.body.data.hudLayout.modes.elimination.items[0].scale,
      ).toBe(1.1);
    });

    it('BF44: a device clock ahead is capped at the server time', async () => {
      const before = Date.now();
      const res = await request(h.server)
        .patch('/settings')
        .set(as(s))
        .send(hud('2099-01-01T00:00:00.000Z', 1.2));
      expect(res.status).toBe(200);
      const at = Date.parse(res.body.data.hudLayout.updatedAt);
      expect(at).toBeGreaterThanOrEqual(before - 1000);
      expect(at).toBeLessThanOrEqual(Date.now() + 1000);
      expect(
        res.body.data.hudLayout.modes.elimination.items[0].scale,
      ).toBe(1.2);
    });

    it.each([
      [
        'an unknown id',
        { id: 'nitro', anchor: 'BR', x: 1, y: 1, scale: 1, opacity: 1 },
      ],
      [
        'gauge under 100 %',
        { id: 'speedGauge', anchor: 'TR', x: 1, y: 1, scale: 0.9, opacity: 1 },
      ],
      [
        'opacity under 40 %',
        { id: 'brake', anchor: 'BR', x: 1, y: 1, scale: 1, opacity: 0.3 },
      ],
      [
        'x past 1920',
        { id: 'minimap', anchor: 'TL', x: 1921, y: 1, scale: 1, opacity: 1 },
      ],
      [
        'EXIT CAR outside Drift Club',
        { id: 'exitCar', anchor: 'BR', x: 195, y: 470, scale: 1, opacity: 1 },
      ],
      [
        'the wheel next to the steer pair',
        { id: 'steerWheel', anchor: 'BL', x: 240, y: 200, scale: 1, opacity: 1 },
      ],
    ])('BF54: one bad item (%s) refuses the whole layout', async (_n, bad) => {
      const body = hud(new Date().toISOString(), 1);
      if (bad.id === 'steerWheel')
        body.hudLayout.modes.elimination.items.push(
          { ...bad, id: 'steerLeft', x: 181, y: 141 },
          { ...bad, id: 'steerRight', x: 370, y: 141 },
        );
      body.hudLayout.modes.elimination.items.push(bad);
      const res = await request(h.server)
        .patch('/settings')
        .set(as(s))
        .send(body);
      expect(res.status).toBe(400);
      const get = await request(h.server).get('/settings').set(as(s));
      expect(
        get.body.data.hudLayout.modes.elimination.items[0].scale,
      ).toBe(1.2);
    });

    it('BF54: an unknown mode key or a duplicate id refuses the whole layout', async () => {
      const dup = hud(new Date().toISOString(), 1);
      dup.hudLayout.modes.elimination.items.push(
        dup.hudLayout.modes.elimination.items[0],
      );
      const unknown = {
        hudLayout: {
          ...hud(new Date().toISOString(), 1).hudLayout,
          modes: { royal: { mirror: false, items: [] } },
        },
      };
      for (const body of [dup, unknown]) {
        const res = await request(h.server)
          .patch('/settings')
          .set(as(s))
          .send(body);
        expect(res.status).toBe(400);
      }
    });

    it('BF54: a version 1 layout (BF44 build) is copied to every mode and read back as version 2', async () => {
      const res = await request(h.server)
        .patch('/settings')
        .set(as(s))
        .send({
          hudLayout: {
            version: 1,
            updatedAt: new Date().toISOString(),
            items: [
              { id: 'minimap', anchor: 'TL', x: 300, y: 280, scale: 1, opacity: 0.6 },
            ],
          },
        });
      expect(res.status).toBe(200);
      expect(res.body.data.hudLayout.version).toBe(2);
      expect(Object.keys(res.body.data.hudLayout.modes)).toHaveLength(6);
      expect(res.body.data.hudLayout.modes.duel.items).toEqual([
        { id: 'minimap', anchor: 'TL', x: 300, y: 280, scale: 1, opacity: 0.6 },
      ]);
      expect(res.body.data.hudLayout.modes.training.items).toEqual([]);
    });
  });

  describe('/auth/link|unlink/provider codes (SET-10a/b)', () => {
    let a: GuestSession;
    let b: GuestSession;
    beforeAll(async () => {
      a = await h.auth('pc2_m12-link-a');
      b = await h.auth('pc2_m12-link-b');
    });

    /** APP-11 state on /user/find (Authentication R5). */
    const linkPrompt = async (s: GuestSession) => {
      const res = await request(h.server)
        .get('/user/find?fields=completedMatches,accountLinked,showLinkPrompt')
        .set(as(s));
      expect(res.status).toBe(200);
      return res.body.data as {
        accountLinked: boolean;
        showLinkPrompt: boolean;
      };
    };

    it('guest links Google; APP-11 never shows again', async () => {
      // Fixture: a guest past the 10th match, prompt due.
      await h.connection
        .collection('users')
        .updateOne(
          { _id: new Types.ObjectId(a.mongoId) },
          { $set: { completedMatches: 10 } },
        );
      await h.app.get(UserService).invalidateProfileCaches(a.mongoId);
      expect(await linkPrompt(a)).toMatchObject({
        accountLinked: false,
        showLinkPrompt: true,
      });

      const res = await request(h.server)
        .post('/auth/link/provider')
        .set(as(a))
        .send({ authType: AuthType.GOOGLE, auth_code: 'one' });
      expect(res.status).toBe(200);
      expect(res.body.providers).toEqual([AuthType.GOOGLE]);
      const view = await request(h.server).get('/settings').set(as(a));
      expect(view.body.data.account).toEqual({ sign_in_methods: ['google'] });
      expect(await linkPrompt(a)).toMatchObject({
        accountLinked: true,
        showLinkPrompt: false,
      });
    });

    it('the same Google identity on another account → 409 LINK_CONFLICT', async () => {
      const res = await request(h.server)
        .post('/auth/link/provider')
        .set(as(b))
        .send({ authType: AuthType.GOOGLE, auth_code: 'one' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('LINK_CONFLICT');
      expect(res.body.message).toMatch(/already linked/);
    });

    it('a second Google on the same account → 409 PROVIDER_ALREADY_LINKED', async () => {
      const res = await request(h.server)
        .post('/auth/link/provider')
        .set(as(a))
        .send({ authType: AuthType.GOOGLE, auth_code: 'two' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('PROVIDER_ALREADY_LINKED');
    });

    it('unlinking the only sign-in → 409 UNLINK_BLOCKED', async () => {
      const res = await request(h.server)
        .post('/auth/unlink/provider')
        .set(as(a))
        .send({ authType: AuthType.GOOGLE });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('UNLINK_BLOCKED');
    });

    it('unlinking a provider that is not linked → 400 PROVIDER_NOT_LINKED', async () => {
      const res = await request(h.server)
        .post('/auth/unlink/provider')
        .set(as(a))
        .send({ authType: AuthType.APPLE });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('PROVIDER_NOT_LINKED');
    });

    it('6th link/unlink try in the hour → 429 LINK_RATE_LIMITED (Authentication Rule 15)', async () => {
      // Account a has used 4 of its 5 (refused tries count too).
      const unlinkApple = () =>
        request(h.server)
          .post('/auth/unlink/provider')
          .set(as(a))
          .send({ authType: AuthType.APPLE });
      expect((await unlinkApple()).status).toBe(400);

      const limited = await unlinkApple();
      expect(limited.status).toBe(429);
      expect(limited.body.code).toBe('LINK_RATE_LIMITED');
      expect(limited.body.retry_after_s).toBeGreaterThan(3500);
      expect(limited.body.retry_after_s).toBeLessThanOrEqual(3600);

      const link = await request(h.server)
        .post('/auth/link/provider')
        .set(as(a))
        .send({ authType: AuthType.APPLE, auth_code: 'apple-one' });
      expect(link.status).toBe(429);
      expect(link.body.code).toBe('LINK_RATE_LIMITED');

      // Account b has its own budget.
      const other = await request(h.server)
        .post('/auth/unlink/provider')
        .set(as(b))
        .send({ authType: AuthType.APPLE });
      expect(other.status).toBe(400);

      await h.redis.del(`auth:link-rl:${a.mongoId}`);
      await h.redis.del(`auth:link-rl:${b.mongoId}`);
    });
  });

  describe('SET-14 data export', () => {
    let s: GuestSession;
    let other: GuestSession;
    let exportId: string;
    beforeAll(async () => {
      s = await h.auth('pc2_m12-export');
      other = await h.auth('pc2_m12-export-other');
    });

    it('request → 202 pending; a second request → 409 EXPORT_PENDING', async () => {
      const res = await request(h.server)
        .post('/settings/data-export')
        .set(as(s));
      expect(res.status).toBe(202);
      expect(res.body.data.status).toBe('pending');
      exportId = res.body.data.id;

      const again = await request(h.server)
        .post('/settings/data-export')
        .set(as(s));
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('EXPORT_PENDING');
    });

    it('the job builds it and the DATA_EXPORT_READY Inbox row arrives', async () => {
      await h.app.get(DataExportService).processDue(50);

      const latest = await request(h.server)
        .get('/settings/data-export')
        .set(as(s));
      expect(latest.status).toBe(200);
      expect(latest.body.data).toMatchObject({ id: exportId, status: 'ready' });
      expect(latest.body.data.bytes).toBeGreaterThan(0);

      const inbox = await request(h.server).get('/v1/notif/inbox').set(as(s));
      const row = (inbox.body.data as { type: string; vars: unknown }[]).find(
        (m) => m.type === InboxMessageType.DATA_EXPORT_READY,
      );
      // Notifications Copy row DATA_EXPORT_READY (Inbox only; CTA "Download").
      expect(row).toMatchObject({
        title: 'Your data is ready',
        body: 'Your Sultan X data export is ready. Open this message to download it.',
        vars: { export_id: exportId },
      });
    });

    it('the owner downloads the JSON file; nobody else can', async () => {
      const res = await request(h.server)
        .get(`/settings/data-export/${exportId}`)
        .set(as(s));
      expect(res.status).toBe(200);
      expect(res.headers['content-disposition']).toContain(
        `sultanx-data-${exportId}.json`,
      );
      const file = JSON.parse(res.text);
      expect(file).toMatchObject({
        format: 'sultanx-account-export',
        export_id: exportId,
        account: { _id: s.mongoId, playerId: s.playerId },
      });
      expect(res.text).not.toMatch(/"authId"|secret|Hash"/);

      const stranger = await request(h.server)
        .get(`/settings/data-export/${exportId}`)
        .set(as(other));
      expect(stranger.status).toBe(404);
      expect(stranger.body.code).toBe('EXPORT_NOT_FOUND');
    });
  });

  describe('account deletion clears M12 state and Redis (G03)', () => {
    it('SET-11b Delete schedules the deletion; the account plays on until the job', async () => {
      const s = await h.auth('pc2_m12-delete');
      const res = await request(h.server).delete('/user/delete/me').set(as(s));
      expect(res.status).toBe(200);

      const req = await h.connection
        .collection('account-deletion-requests')
        .findOne({ userId: new Types.ObjectId(s.mongoId) });
      expect(req).toBeTruthy();
      rawRows.push({ collection: 'account-deletion-requests', id: req!._id });
      expect(req!.status).toBe(DeleteAccReqStatus.PENDING);
      expect(new Date(req!.deleteAt as Date).getTime()).toBeGreaterThan(
        Date.now(),
      );
    });

    it('purge removes per-account state and every Redis key with the user id', async () => {
      const s = await h.auth('pc2_m12-purge');
      const uid = new Types.ObjectId(s.mongoId);

      await request(h.server).post('/settings/data-export').set(as(s));
      const boost = await h.connection
        .collection('lxp_boosts')
        .insertOne({ userId: uid, pc2_m12: true });
      rawRows.push({ collection: 'lxp_boosts', id: boost.insertedId });
      const ledger = await h.connection
        .collection('wallet_transactions')
        .insertOne({ userId: uid, pc2_m12: true });
      rawRows.push({
        collection: 'wallet_transactions',
        id: ledger.insertedId,
      });
      const match = await h.connection.collection('match-history').insertOne({
        roomId: `pc2_m12-${h.cleanup.runId}`,
        scoreboard: [
          { playerId: s.playerId, player_name: 'pc2_m12', score: 10 },
          { playerId: 'pc2_m12-other', player_name: 'Other', score: 5 },
        ],
      });
      rawRows.push({ collection: 'match-history', id: match.insertedId });
      await h.redis.set(`pc2_m12:${s.mongoId}:probe`, { x: 1 });

      const result = await h.app.get(UserService).deleteUserAllData(s.mongoId);
      expect(result.done).toBe(true);
      expect(result.completedSteps).toEqual(
        expect.arrayContaining([
          'data-exports',
          'name-history',
          'match-history',
          'redis-cache',
        ]),
      );

      expect(
        await h.connection
          .collection('data_exports')
          .countDocuments({ userId: uid }),
      ).toBe(0);
      expect(
        await h.connection
          .collection('lxp_boosts')
          .countDocuments({ userId: uid }),
      ).toBe(0);
      expect(await h.redis.get(`pc2_m12:${s.mongoId}:probe`)).toBeNull();

      // Legal Rule 3: the match stays for the other Captains, without identity.
      const row = await h.connection
        .collection('match-history')
        .findOne({ _id: match.insertedId });
      expect(row!.scoreboard).toEqual([
        expect.objectContaining({
          playerId: '',
          player_name: ANONYMISED_CAPTAIN_NAME,
          deleted: true,
          score: 10,
        }),
        expect.objectContaining({ playerId: 'pc2_m12-other', score: 5 }),
      ]);
      // The RC/RG ledger is a kept record.
      expect(
        await h.connection
          .collection('wallet_transactions')
          .countDocuments({ userId: uid }),
      ).toBe(1);
    });
  });
});
