import type { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import * as bcrypt from 'bcrypt';
import Redis from 'ioredis';
import { Types, type Connection } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { UserRole } from '../src/modules/user/schemas/user.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';

/**
 * GDD restructure Phase A against the local DB: staff permissions, the shared
 * audit log, and DriftGame-compatible config writes. Creates its own staff
 * accounts and removes everything it wrote.
 */
const PASSWORD = 'E2eStaffPass123!';
const TAG = `e2e-gdd-${Date.now()}`;
const ROLES = {
  admin: UserRole.ADMIN,
  liveOps: UserRole.LIVE_OPS,
  design: UserRole.DESIGN,
  support: UserRole.SUPPORT,
} as const;
type Who = keyof typeof ROLES;

const redisClient = () =>
  new Redis({
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT),
    username: process.env.REDIS_USERNAME,
    password: process.env.REDIS_PASSWORD,
  });

describe('GDD restructure: access, audit, game config (e2e)', () => {
  let app: INestApplication<App>;
  let db: Connection;
  const ids: Record<string, Types.ObjectId> = {};
  const tokens: Partial<Record<Who, string>> = {};
  let flagsActiveBefore: number | null = null;
  const createdFlagVersions: number[] = [];
  const createdLobbyVersions: number[] = [];

  const as = (who: Who) => ({ Authorization: `Bearer ${tokens[who]}` });

  beforeAll(async () => {
    const uri = process.env.MONGODB_URI ?? '';
    if (!/127\.0\.0\.1|localhost/.test(uri)) {
      throw new Error('Refusing to run: MONGODB_URI is not local');
    }
    app = await createE2eApp();
    db = app.get<Connection>(getConnectionToken());
    const hash = await bcrypt.hash(PASSWORD, 10);

    for (const [who, role] of Object.entries(ROLES)) {
      const id = new Types.ObjectId();
      ids[who] = id;
      await db.collection('users').insertOne({
        _id: id,
        playerId: `${TAG}-${who}`.slice(0, 40),
        role,
        firstName: 'E2E',
        lastName: who,
        accStatus: 1,
        liveStatus: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.collection('userAuthProviders').insertOne({
        userId: id,
        authType: 4,
        authId: `${TAG}-${who}@e2e.test`,
        metaData: { password: hash },
        status: 1,
        linkedAt: new Date(),
      });
      const res = await request(app.getHttpServer())
        .post('/admin/auth/login/email')
        .send({ email: `${TAG}-${who}@e2e.test`, password: PASSWORD });
      expect(res.status).toBe(200);
      tokens[who as Who] = res.body.access_token as string;
    }

    const active = await db
      .collection('config_entries')
      .findOne({ key: 'flags', status: 'active' });
    flagsActiveBefore = (active?.version as number | undefined) ?? null;
  });

  afterAll(async () => {
    if (db) {
      const userIds = Object.values(ids);
      if (createdFlagVersions.length) {
        await db.collection('config_entries').deleteMany({
          key: 'flags',
          version: { $in: createdFlagVersions },
        });
      }
      if (createdLobbyVersions.length) {
        await db.collection('config_entries').deleteMany({
          key: 'lobby',
          version: { $in: createdLobbyVersions },
          status: 'draft',
        });
      }
      if (flagsActiveBefore != null) {
        await db
          .collection('config_entries')
          .updateOne(
            { key: 'flags', version: flagsActiveBefore },
            { $set: { status: 'active', retiredAt: null } },
          );
      }
      // Test rows only; the log is append-only for the apps, not for cleanup.
      await db
        .collection('admin_audit_log')
        .deleteMany({ actorId: { $in: userIds } });
      await db.collection('inbox_messages').deleteMany({ userId: { $in: userIds } });
      await db.collection('wallet_transactions').deleteMany({ userId: { $in: userIds } });
      await db.collection('userAuthProviders').deleteMany({ userId: { $in: userIds } });
      await db.collection('users').deleteMany({ _id: { $in: userIds } });
      const redis = redisClient();
      await redis.del(
        ...userIds.map((id) => `driftgame:sessions:${id.toHexString()}`),
        'driftgame:config:active:flags',
      );
      redis.disconnect();
    }
    if (app) await closeE2eApp(app);
  });

  describe('permissions', () => {
    it('lets Live-Ops open Live Ops pages but not edit design values', async () => {
      const server = app.getHttpServer();
      await request(server)
        .get('/admin/gamemode/findall?limit=1&page=0')
        .set(as('liveOps'))
        .expect(200);
      await request(server)
        .get('/admin/rank-config/active')
        .set(as('liveOps'))
        .expect(200);
      await request(server)
        .patch(`/admin/rank-config/update/${new Types.ObjectId().toHexString()}`)
        .set(as('liveOps'))
        .send({})
        .expect(403);
    });

    it('keeps Support away from Lobby Config pages (LC-R8)', async () => {
      await request(app.getHttpServer())
        .get('/admin/gamemode/findall?limit=1&page=0')
        .set(as('support'))
        .expect(403);
      await request(app.getHttpServer())
        .get('/admin/game-config/keys')
        .set(as('support'))
        .expect(403);
    });

    it('refuses Crew Config to Support; Design and Live-Ops pass the guard (TC-736 / TC-743)', async () => {
      const server = app.getHttpServer();
      const missing = new Types.ObjectId().toHexString();
      await request(server)
        .get('/admin/crew-config/search?limit=1&page=0')
        .set(as('support'))
        .expect(403);
      await request(server)
        .post('/admin/crew-config/create')
        .set(as('support'))
        .send({})
        .expect(403);
      await request(server)
        .patch(`/admin/crew-config/update/${missing}`)
        .set(as('support'))
        .send({ maxMembers: 30 })
        .expect(403);
      await request(server)
        .delete(`/admin/crew-config/delete/${missing}`)
        .set(as('support'))
        .expect(403);
      // Support keeps the Crews page (social).
      await request(server)
        .get('/admin/crew/search?limit=1&page=0')
        .set(as('support'))
        .expect(200);
      await request(server)
        .get('/admin/crew-config/search?limit=1&page=0')
        .set(as('liveOps'))
        .expect(200);
      // Past the guard: an unknown id is 404, not 403. Nothing is written.
      for (const who of ['design', 'liveOps'] as const) {
        await request(server)
          .patch(`/admin/crew-config/update/${missing}`)
          .set(as(who))
          .send({ maxMembers: 30 })
          .expect(404);
      }
    });

    it('returns the role and its grants from verify/me', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/auth/verify/me')
        .set(as('design'))
        .expect(200);
      expect(res.body).toMatchObject({
        role: UserRole.DESIGN,
        grants: { design: 'write', liveops: 'read' },
      });
    });
  });

  describe('game modes and rank config', () => {
    it('keeps the 7-mode roster and design values fixed', async () => {
      const server = app.getHttpServer();
      await request(server).post('/admin/gamemode/create').set(as('admin')).expect(404);
      await request(server)
        .delete(`/admin/gamemode/delete/${new Types.ObjectId().toHexString()}`)
        .set(as('admin'))
        .expect(404);
      const list = await request(server)
        .get('/admin/gamemode/findall?limit=10&page=0')
        .set(as('liveOps'))
        .expect(200);
      const duel = (list.body.data as { id: string; code: string | null }[]).find(
        (mode) => mode.code === 'drift_duel',
      );
      expect(duel).toBeDefined();
      await request(server)
        .patch(`/admin/gamemode/update/${duel!.id}`)
        .set(as('liveOps'))
        .send({ players: 3 })
        .expect(400);
    });

    it('keeps DriftGame-only rank fields when the form leaves them out', async () => {
      const server = app.getHttpServer();
      const active = await request(server)
        .get('/admin/rank-config/active')
        .set(as('design'))
        .expect(200);
      const doc = active.body.data as {
        id: string;
        driftDuel: Record<string, unknown>;
      };
      const stored = await db
        .collection('rankConfigs')
        .findOne({ _id: new Types.ObjectId(doc.id) });
      if (stored?.driftDuel?.lossVs1HigherMult === undefined) {
        // Old local document without the field: nothing to keep.
        return;
      }
      const before = stored.driftDuel.lossVs1HigherMult as number;
      const sent = { ...(stored.driftDuel as Record<string, unknown>) };
      delete sent.lossVs1HigherMult;
      delete sent.lossVs2PlusHigherMult;
      await request(server)
        .patch(`/admin/rank-config/update/${doc.id}`)
        .set(as('design'))
        .send({ driftDuel: sent })
        .expect(200);
      const after = await db
        .collection('rankConfigs')
        .findOne({ _id: new Types.ObjectId(doc.id) });
      expect(after?.driftDuel?.lossVs1HigherMult).toBe(before);
    });
  });

  describe('players and support (Phase C)', () => {
    it('sends an Inbox notice the way DriftGame stores admin_notice', async () => {
      const res = await request(app.getHttpServer())
        .post('/admin/inbox/notice')
        .set(as('support'))
        .send({
          userIds: [ids.liveOps.toHexString()],
          text: { en: 'Compensation for the outage', ar: 'تعويض عن الانقطاع' },
          deeplink: 'sultanx://inbox',
        })
        .expect(201);
      expect(res.body.data.sent).toBe(1);
      const row = await db
        .collection('inbox_messages')
        .findOne({ userId: ids.liveOps });
      expect(row).toMatchObject({
        type: 'admin_notice',
        template: 'default',
        category: 'system',
        nt: null,
        retention: '90d',
        readAt: null,
        text: { en: 'Compensation for the outage', ar: 'تعويض عن الانقطاع' },
      });
      expect(String(row?.dedupeKey)).toMatch(/^admin_notice:notice:[0-9a-f]{24}$/);
      const days =
        ((row?.expiresAt as Date).getTime() - (row?.createdAt as Date).getTime()) /
        86_400_000;
      expect(Math.round(days)).toBe(90);
    });

    it('shows a player lookup to Support without sign-in secrets', async () => {
      const res = await request(app.getHttpServer())
        .get(`/admin/player-lookup/${ids.liveOps.toHexString()}`)
        .set(as('support'))
        .expect(200);
      expect(res.body.data.profile.id).toBe(ids.liveOps.toHexString());
      expect(res.body.data.signIns.data).toHaveLength(1);
      expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
      expect(res.body.data.inbox.data.length).toBeGreaterThanOrEqual(1);
    });

    it('lists anti-cheat flags read-only', async () => {
      const res = await request(app.getHttpServer())
        .get('/admin/anti-cheat/flags?status=open&limit=5')
        .set(as('liveOps'))
        .expect(200);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it('never leaves the game without an active season', async () => {
      const active = await db.collection('seasons').findOne({ isActive: true });
      if (!active) return;
      const server = app.getHttpServer();
      await request(server)
        .post(`/admin/season/deactivate/${String(active._id)}`)
        .set(as('admin'))
        .expect(400);
      await request(server)
        .delete(`/admin/season/delete/${String(active._id)}`)
        .set(as('admin'))
        .expect(400);
    });

    it('clears DriftGame user caches after a wallet credit', async () => {
      const raw = redisClient();
      const user = ids.support.toHexString();
      await raw.set(`driftgame:userData:${user}:canonical`, '{"totalRc":0}');
      await request(app.getHttpServer())
        .post('/admin/wallet/credit')
        .set(as('admin'))
        .send({ userId: user, currency: 'RC', amount: 5, note: 'e2e credit' })
        .expect(200);
      expect(await raw.exists(`driftgame:userData:${user}:canonical`)).toBe(0);
      raw.disconnect();
    });
  });

  describe('read-only records', () => {
    it.each([
      ['post', '/admin/match-history/create'],
      ['post', '/admin/game-data-transaction/create'],
      ['post', '/admin/leaderboard/create'],
      ['get', '/admin/leaderboard/seed'],
    ] as const)('%s %s is gone', async (method, path) => {
      await request(app.getHttpServer())[method](path).set(as('admin')).expect(404);
    });
  });

  describe('game config', () => {
    it('drafts and activates like DriftGame, with audit and change signal', async () => {
      const server = app.getHttpServer();
      const raw = redisClient();
      const sub = redisClient();
      const messages: string[] = [];
      await sub.subscribe('config:changed');
      sub.on('message', (_channel, message: string) => messages.push(message));
      await raw.set('driftgame:config:active:flags', '{"version":0}');

      const draft = await request(server)
        .post('/admin/game-config/flags/draft')
        .set(as('liveOps'))
        .set('X-Audit-Reason', encodeURIComponent('e2e flag check'))
        .send({ payload: { e2e_check: true }, reason: 'e2e flag check' })
        .expect(201);
      const version = draft.body.data.version as number;
      createdFlagVersions.push(version);

      await request(server)
        .post(`/admin/game-config/flags/${version}/activate`)
        .set(as('liveOps'))
        .send({ reason: 'e2e flag check' })
        .expect(200);

      const active = await db
        .collection('config_entries')
        .find({ key: 'flags', status: 'active' })
        .toArray();
      expect(active.map((row) => row.version)).toEqual([version]);
      if (flagsActiveBefore != null) {
        const prev = await db
          .collection('config_entries')
          .findOne({ key: 'flags', version: flagsActiveBefore });
        expect(prev?.status).toBe('retired');
      }
      expect(await raw.exists('driftgame:config:active:flags')).toBe(0);

      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(messages).toContain(JSON.stringify({ key: 'flags', version }));

      const audit = await db
        .collection('admin_audit_log')
        .find({ actorId: ids.liveOps, target: 'config:flags' })
        .toArray();
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        role: 'LIVE_OPS',
        reason: 'e2e flag check',
        outcome: 'ok',
        after: { version, payload: { e2e_check: true } },
      });

      await sub.quit();
      raw.disconnect();
    });

    it('enforces DriftGame editors and schemas', async () => {
      const server = app.getHttpServer();
      await request(server)
        .post('/admin/game-config/flags/draft')
        .set(as('design'))
        .send({ payload: { x: true } })
        .expect(403);
      const bad = await request(server)
        .post('/admin/game-config/flags/draft')
        .set(as('liveOps'))
        .send({ payload: { NotSnake: 'yes' } })
        .expect(400);
      expect(bad.body.code).toBe('CONFIG_INVALID');
      await request(server)
        .post('/admin/game-config/maintenance/draft')
        .set(as('admin'))
        .send({ payload: {} })
        .expect(403);
    });

    it('accepts a Lobby Config draft and rejects scoring or player counts in it', async () => {
      const server = app.getHttpServer();
      const current = await request(server)
        .get('/admin/game-config/lobby')
        .set(as('liveOps'))
        .expect(200);
      const payload = current.body.data.active.payload as Record<string, unknown> & {
        modes: { drift_duel: Record<string, unknown> };
      };
      const draft = await request(server)
        .post('/admin/game-config/lobby/draft')
        .set(as('liveOps'))
        .send({ payload: { ...payload, bot_fill_wait_s: 45 }, reason: 'e2e lobby' })
        .expect(201);
      createdLobbyVersions.push(draft.body.data.version as number);

      const forbidden = await request(server)
        .post('/admin/game-config/lobby/draft')
        .set(as('liveOps'))
        .send({
          payload: {
            ...payload,
            modes: {
              ...payload.modes,
              drift_duel: { ...payload.modes.drift_duel, players: 4 },
            },
          },
        })
        .expect(400);
      expect(forbidden.body.code).toBe('CONFIG_INVALID');
    });

    it('records failed admin writes in the audit log', async () => {
      const rows = await db
        .collection('admin_audit_log')
        .find({ actorId: ids.design, outcome: 'error' })
        .toArray();
      expect(rows.length).toBeGreaterThanOrEqual(1);
    });
  });
});
