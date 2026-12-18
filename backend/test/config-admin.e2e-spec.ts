/**
 * Generic config admin API (T35, MF1) on the full app and the dev Mongo:
 * - reads for ADMIN / LIVE_OPS / DESIGN / LEAD; 403 for MARKETING, VIEWER,
 *   SUPPORT (shared roles, M26a) and players;
 * - draft → activate by a key editor: audit row, `/config/client` serves the
 *   change with a new ETag, rollback restores the old version and ETag;
 * - rank changes need LEAD approval (409 until approved; audit role LEAD);
 * - a token + session written the way the admin backend writes them is
 *   accepted (staff auth bridge: same ACCESS_TOKEN_SECRET and Redis).
 *
 * Only `flags` goes live, for a few seconds, and is rolled back; every
 * `config_entries` row this spec adds is deleted afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=config-admin
 */
import { randomUUID } from 'crypto';
import request from 'supertest';
import { sign } from 'jsonwebtoken';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RemoteConfigService } from '../src/modules/config/config.service';

const ROLE = {
  ADMIN: 1,
  LIVE_OPS: 2,
  DESIGN: 3,
  MARKETING: 4,
  VIEWER: 5,
  LEAD: 6,
  SUPPORT: 7,
} as const;
type RoleName = keyof typeof ROLE;

describe('Config admin API T35 (e2e)', () => {
  let h: E2eHarness;
  let config: RemoteConfigService;
  let player: GuestSession;
  const staff = {} as Record<RoleName, GuestSession>;
  /** `config_entries` rows created here, deleted in afterAll. */
  const created: Array<{ key: string; version: number }> = [];
  let flagsBefore = 0;

  beforeAll(async () => {
    h = await createE2eHarness();
    config = h.app.get(RemoteConfigService);
    player = await h.auth('cfg-admin-player');
    for (const name of Object.keys(ROLE) as RoleName[]) {
      const s = await h.auth(`cfg-admin-${name.toLowerCase()}`);
      await h.connection
        .collection('users')
        .updateOne(
          { _id: new Types.ObjectId(s.mongoId) },
          { $set: { role: ROLE[name] } },
        );
      staff[name] = s;
    }
    flagsBefore = (await config.getActive('flags', { fresh: true })).version;
  }, 240000);

  afterAll(async () => {
    try {
      const flags = await config.getActive('flags', { fresh: true });
      if (flagsBefore > 0 && flags.version !== flagsBefore) {
        await config
          .activate('flags', flagsBefore, {
            reason: 'e2e config-admin: restore',
          })
          .catch((err: unknown) =>
            console.error(`flags NOT restored to v${flagsBefore}`, err),
          );
      }
      for (const row of created) {
        await h.connection
          .collection('config_entries')
          .deleteOne({ ...row, status: { $ne: 'active' } });
      }
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  const as = (name: RoleName | 'PLAYER') =>
    h.authHeader(
      name === 'PLAYER' ? player.accessToken : staff[name].accessToken,
    );

  describe('roles (M26a)', () => {
    it.each(['ADMIN', 'LIVE_OPS', 'DESIGN', 'LEAD'] as RoleName[])(
      '%s can list keys',
      async (name) => {
        const res = await request(h.server).get('/config/admin').set(as(name));
        expect(res.status).toBe(200);
        const prosperity = res.body.data.find(
          (k: { key: string }) => k.key === 'prosperity',
        );
        expect(prosperity).toMatchObject({
          editors: ['ADMIN', 'LIVE_OPS'],
          approval_rules: true,
        });
      },
    );

    it.each(['MARKETING', 'VIEWER', 'SUPPORT'] as RoleName[])(
      '%s is refused on every config admin route',
      async (name) => {
        // Built one at a time: each supertest call listens on the server.
        const calls = [
          () => request(h.server).get('/config/admin'),
          () => request(h.server).get('/config/admin/lobby'),
          () =>
            request(h.server)
              .post('/config/admin/flags/drafts')
              .send({ payload: {} }),
          () =>
            request(h.server).post('/config/admin/flags/versions/1/approve'),
          () => request(h.server).get('/config/admin/app-status'),
        ];
        for (const call of calls) {
          expect((await call().set(as(name))).status).toBe(403);
        }
      },
    );

    it('players get 403, no token gets 401', async () => {
      expect(
        (await request(h.server).get('/config/admin').set(as('PLAYER'))).status,
      ).toBe(403);
      expect((await request(h.server).get('/config/admin')).status).toBe(401);
    });

    it('DESIGN cannot draft a LIVE_OPS key (registry editors)', async () => {
      const res = await request(h.server)
        .post('/config/admin/flags/drafts')
        .set(as('DESIGN'))
        .send({ payload: { e2e_x: true } });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('CONFIG_NOT_EDITOR');
    });
  });

  describe('draft → activate → rollback (flags)', () => {
    it('validates without writing', async () => {
      const before = await h.connection
        .collection('config_entries')
        .countDocuments({ key: 'flags' });
      const bad = await request(h.server)
        .post('/config/admin/flags/validate')
        .set(as('LIVE_OPS'))
        .send({ payload: { 'Bad-Name': true } });
      expect(bad.status).toBe(200);
      expect(bad.body.data.valid).toBe(false);
      const after = await h.connection
        .collection('config_entries')
        .countDocuments({ key: 'flags' });
      expect(after).toBe(before);
    });

    it('goes live with an audit row and a new /config/client ETag, then rolls back', async () => {
      const etagOf = async () =>
        (await request(h.server).get('/config/client')).headers.etag as string;
      const etag0 = await etagOf();
      const current = (await config.get('flags')) as Record<string, boolean>;
      const flag = `e2e_${randomUUID().slice(0, 8)}`;
      const reason = `e2e config-admin ${flag}`;

      const draft = await request(h.server)
        .post('/config/admin/flags/drafts')
        .set(as('LIVE_OPS'))
        .send({ payload: { ...current, [flag]: true }, reason });
      expect(draft.status).toBe(201);
      const version = draft.body.data.version as number;
      created.push({ key: 'flags', version });
      expect(draft.body.data).toMatchObject({
        status: 'draft',
        approval_required: null,
      });

      const live = await request(h.server)
        .post(`/config/admin/flags/versions/${version}/activate`)
        .set(as('LIVE_OPS'))
        .send({ reason });
      expect(live.status).toBe(200);
      expect(live.body.data.status).toBe('active');

      const client = await request(h.server).get('/config/client');
      expect(client.body.data.flags[flag]).toBe(true);
      expect(client.headers.etag).not.toBe(etag0);

      const audit = await h.connection
        .collection('admin_audit_log')
        .findOne(
          { target: 'config:flags', reason, role: 'LIVE_OPS' },
          { sort: { _id: -1 } },
        );
      expect(audit).toMatchObject({ outcome: 'ok' });

      const history = await request(h.server)
        .get('/config/admin/flags/history?limit=2')
        .set(as('LEAD'));
      expect(history.status).toBe(200);
      expect(history.body.data[0]).toMatchObject({ version, status: 'active' });

      const back = await request(h.server)
        .post('/config/admin/flags/rollback')
        .set(as('LIVE_OPS'))
        .send({ version: flagsBefore, reason: `${reason} rollback` });
      expect(back.status).toBe(200);
      expect(back.body.data.status).toBe('active');
      expect(await etagOf()).toBe(etag0);
    });
  });

  describe('LEAD approval (rank)', () => {
    it('409 until LEAD approves; the approval is audited as LEAD', async () => {
      const current = (await config.getActive('rank', { fresh: true })).payload;
      // §139 update 10: "season" is refused now, so the sample change is
      // Malik's soft-reset carry % (70, or 75 when 70 is already live).
      const malik = current.soft_reset.malik;
      const next = {
        ...current,
        soft_reset: {
          ...current.soft_reset,
          malik: { ...malik, carry_pct: malik.carry_pct === 70 ? 75 : 70 },
        },
      };
      const draft = await request(h.server)
        .post('/config/admin/rank/drafts')
        .set(as('DESIGN'))
        .send({
          payload: next,
          reason: 'e2e config-admin rank · GDD: Rank Algorithm #11',
        });
      expect(draft.status).toBe(201);
      const version = draft.body.data.version as number;
      created.push({ key: 'rank', version });
      expect(draft.body.data.approval_required).toBe('rank rule change');

      const early = await request(h.server)
        .post(`/config/admin/rank/versions/${version}/activate`)
        .set(as('DESIGN'));
      expect(early.status).toBe(409);
      expect(early.body.code).toBe('CONFIG_APPROVAL_REQUIRED');

      // Editors cannot approve, nor ADMIN (BF61, Lobby Config #11); LEAD can.
      expect(
        (
          await request(h.server)
            .post(`/config/admin/rank/versions/${version}/approve`)
            .set(as('DESIGN'))
        ).status,
      ).toBe(403);
      const admin = await request(h.server)
        .post(`/config/admin/rank/versions/${version}/approve`)
        .set(as('ADMIN'));
      expect(admin.status).toBe(403);
      expect(admin.body.code).toBe('CONFIG_NOT_APPROVER');
      const ok = await request(h.server)
        .post(`/config/admin/rank/versions/${version}/approve`)
        .set(as('LEAD'))
        .send({ reason: 'e2e LEAD sign-off' });
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({
        approved_by: staff.LEAD.mongoId,
        approval_reason: 'e2e LEAD sign-off',
      });
      const audit = await h.connection
        .collection('admin_audit_log')
        .findOne(
          { target: `config:rank@v${version}`, role: 'LEAD' },
          { sort: { _id: -1 } },
        );
      expect(audit).toBeTruthy();
      // Not activated: the shared dev rank rules stay as they are.
    });
  });

  /**
   * BF61 (Ashish 2026-12-14; Lobby Config #11; ADM-47): only LEAD approves
   * Prosperity, never the login that drafted it (A2-I2); the server stamps an
   * emergency change's start at save (A2-I4). Drafts only: the shared dev
   * Prosperity Index is never activated here.
   */
  describe('refused changes write nothing (BF68 A1, §139 update 10)', () => {
    it('scoring: draft, go-live and rollback are 409 CONFIG_GDD_ONLY, ADMIN included; reading stays open', async () => {
      const live = (await config.getActive('scoring', { fresh: true })).payload;
      for (const role of ['ADMIN', 'DESIGN'] as RoleName[]) {
        const draft = await request(h.server)
          .post('/config/admin/scoring/drafts')
          .set(as(role))
          .send({ payload: live, reason: 'e2e config-admin scoring lock' });
        expect(draft.status).toBe(409);
        expect(draft.body.code).toBe('CONFIG_GDD_ONLY');
        const reason = 'e2e config-admin scoring lock';
        const live1 = await request(h.server)
          .post('/config/admin/scoring/versions/1/activate')
          .set(as(role))
          .send({ reason });
        const back = await request(h.server)
          .post('/config/admin/scoring/rollback')
          .set(as(role))
          .send({ version: 1, reason });
        for (const res of [live1, back]) {
          expect(res.status).toBe(409);
          expect(res.body.code).toBe('CONFIG_GDD_ONLY');
        }
      }
      for (const path of ['scoring', 'scoring/history']) {
        const res = await request(h.server)
          .get(`/config/admin/${path}`)
          .set(as('LEAD'));
        expect(res.status).toBe(200);
      }
    });

    it('rank: streak scope "season" is 400 on a draft and in validate', async () => {
      const current = (await config.getActive('rank', { fresh: true })).payload;
      const season = { ...current, streak_scope: 'season' };
      const draft = await request(h.server)
        .post('/config/admin/rank/drafts')
        .set(as('DESIGN'))
        .send({
          payload: season,
          reason: 'e2e config-admin rank season · GDD: Rank Algorithm #11',
        });
      expect(draft.status).toBe(400);
      expect(draft.body.code).toBe('CONFIG_STREAK_SCOPE_FIXED');
      const check = await request(h.server)
        .post('/config/admin/rank/validate')
        .set(as('DESIGN'))
        .send({ payload: season });
      expect(check.status).toBe(200);
      expect(check.body.data).toMatchObject({ valid: false });
    });
  });

  describe('Prosperity sign-off and emergency start (BF61)', () => {
    const emergencyDraft = async () => {
      const active = (await config.getActive('prosperity', { fresh: true }))
        .payload;
      const now = Date.now();
      const history = active.changes.filter(
        (c) => Date.parse(c.effective_from) <= now,
      );
      const inForce = history.at(-1)?.index ?? 1;
      // A 2 % step inside 0.80–1.25 (down, or up when already at 0.80).
      const step = inForce * 0.98 >= 0.8 ? 0.98 : 1.02;
      const index = Math.round(inForce * step * 10_000) / 10_000;
      const opened = new Date(now - 60 * 60 * 1000).toISOString();
      return {
        payload: {
          ...active,
          changes: [
            ...history,
            {
              index,
              effective_from: opened,
              emergency: true,
              statement: { en: 'e2e BF61 Treasury Statement' },
              disclosure: { en: 'e2e BF61 disclosure' },
              category: 'exploit',
            },
          ],
        },
        at: history.length,
        opened,
      };
    };

    it('ADMIN drafts; ADMIN and LIVE_OPS cannot approve; LEAD can; the start is the save time', async () => {
      const { payload, at, opened } = await emergencyDraft();
      const before = Date.now();
      const draft = await request(h.server)
        .post('/config/admin/prosperity/drafts')
        .set(as('ADMIN'))
        .send({ payload, reason: 'e2e BF61 prosperity' });
      expect(draft.status).toBe(201);
      const version = draft.body.data.version as number;
      created.push({ key: 'prosperity', version });

      const stored = await request(h.server)
        .get(`/config/admin/prosperity/versions/${version}`)
        .set(as('ADMIN'));
      const start = Date.parse(
        stored.body.data.payload.changes[at].effective_from as string,
      );
      expect(start).not.toBe(Date.parse(opened));
      expect(start).toBeGreaterThanOrEqual(before - 5_000);
      expect(start).toBeLessThanOrEqual(Date.now() + 5_000);

      for (const name of ['ADMIN', 'LIVE_OPS'] as RoleName[]) {
        const res = await request(h.server)
          .post(`/config/admin/prosperity/versions/${version}/approve`)
          .set(as(name))
          .send({ reason: 'e2e BF61' });
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('CONFIG_NOT_APPROVER');
      }
      const ok = await request(h.server)
        .post(`/config/admin/prosperity/versions/${version}/approve`)
        .set(as('LEAD'))
        .send({ reason: 'e2e BF61 LEAD sign-off' });
      expect(ok.status).toBe(200);
      expect(ok.body.data.approved_by).toBe(staff.LEAD.mongoId);
      // Not activated: the shared dev Prosperity Index stays as it is.
    });

    it('the login that drafted it cannot approve it, even as LEAD', async () => {
      const { payload } = await emergencyDraft();
      const draft = await request(h.server)
        .post('/config/admin/prosperity/drafts')
        .set(as('LIVE_OPS'))
        .send({ payload, reason: 'e2e BF61 self-approval' });
      expect(draft.status).toBe(201);
      const version = draft.body.data.version as number;
      created.push({ key: 'prosperity', version });

      const users = h.connection.collection('users');
      const id = new Types.ObjectId(staff.LIVE_OPS.mongoId);
      await users.updateOne({ _id: id }, { $set: { role: ROLE.LEAD } });
      try {
        const res = await request(h.server)
          .post(`/config/admin/prosperity/versions/${version}/approve`)
          .set(as('LIVE_OPS'))
          .send({ reason: 'e2e BF61' });
        expect(res.status).toBe(403);
        expect(res.body.code).toBe('CONFIG_SELF_APPROVAL');
      } finally {
        await users.updateOne({ _id: id }, { $set: { role: ROLE.LIVE_OPS } });
      }
    });
  });

  describe('staff auth bridge', () => {
    it('accepts a token and session written the way the admin backend writes them', async () => {
      const s = staff.LIVE_OPS;
      const sessionId = randomUUID();
      const now = Date.now();
      // Admin AuthService.persistSession: same key, same fields, Dates as strings.
      await h.redis.hset(`sessions:${s.mongoId}`, {
        session_id: sessionId,
        user_id: s.mongoId,
        hashedToken: 'admin-bcrypt-hash',
        status: 1,
        createdAt: new Date(now).toString(),
        expiresAt: new Date(now + 3_600_000).toString(),
      });
      const token = sign(
        { session_id: sessionId, user_id: s.mongoId },
        process.env.ACCESS_TOKEN_SECRET!,
        { expiresIn: '15m' },
      );
      const res = await request(h.server)
        .get('/config/admin/lobby')
        .set(h.authHeader(token));
      expect(res.status).toBe(200);
      expect(res.body.data.active.payload.modes.drift_duel).toHaveProperty(
        'bot_fill_wait_s',
      );
    });
  });
});
