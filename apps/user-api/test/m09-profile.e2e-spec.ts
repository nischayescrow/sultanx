/**
 * M09 Profile, Mini-Card, Statistics and Match History against the
 * development Mongo (GDD Player Profile + Player Statistics & Match History,
 * FINAL 2026-10-20; decisions A1-tag, O4):
 * - `GET /profile/:playerId` is the one read model: 10-digit Player ID,
 *   Username, Player Level, rank + sub-tier, crew, title, Fortune (lifetime RC
 *   earned, public); RC/RG balances only on your own profile;
 * - unknown, malformed and suspended ids → 404 PROFILE_UNAVAILABLE (SOC-04);
 * - Statistics are public and read-only: ranked (matchmaking) matches only,
 *   season window from `season_calendar`, no loss count, Elimination
 *   positions; nothing the client sends can change them;
 * - Match History is owner-only, last 50, FRIENDLY Custom Room rows, Match
 *   Abandoned rows with the RXP penalty; the legacy route refuses another id.
 * Match rows are written straight to `match-history` / `match-player-data`
 * (settle is G01/G06, paused). Guests and their rows are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m09-profile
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
import { ClockService } from '../src/modules/clock/clock.service';
import { UserService } from '../src/modules/user/user.service';
import { RewardGrantService } from '../src/modules/reward-grant/reward-grant.service';
import { RewardGrantKind } from '../src/modules/reward-grant/schemas/reward-grant.schema';

const ONLINE = 0;
const CREATED = 1;

describe('M09 Profile read model (e2e)', () => {
  let h: E2eHarness;
  let me: GuestSession;
  let other: GuestSession;
  let suspended: GuestSession;
  const matchIds: Types.ObjectId[] = [];
  let modes: Record<string, Types.ObjectId>;
  let s1: { start: Date; end: Date };

  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const get = (s: GuestSession, path: string) =>
    request(h.server).get(path).set(h.authHeader(s.accessToken));

  /** One settled match row (and its match) for `s`. */
  const addMatch = async (
    s: GuestSession,
    mode: 'DriftDual' | 'Eliminate' | 'FreeToPlay',
    row: Record<string, unknown>,
  ) => {
    const matchId = new Types.ObjectId();
    matchIds.push(matchId);
    const createdAt = (row.createdAt as Date) ?? new Date();
    await h.connection.collection('match-history').insertOne({
      _id: matchId,
      roomId: `m09-e2e-${String(matchId)}`,
      gameMode: modes[mode],
      status: 2,
      startedAt: createdAt,
      scoreboard: [],
      createdAt,
      updatedAt: createdAt,
    });
    await h.connection.collection('match-player-data').insertOne({
      userId: oid(s),
      matchId,
      roomType: ONLINE,
      isPrivateRoom: false,
      position: 2,
      finishTimeSec: 120,
      dnfReason: 0,
      xp: 0,
      coins: 0,
      rankXP: 0,
      driftScore: 0,
      topSpeed: 0,
      longestDriftTime: 0,
      highestSingleDriftScore: 0,
      reachedFinal3: false,
      settled: true,
      settledAt: createdAt,
      multiAttempt: mode === 'FreeToPlay',
      updatedAt: createdAt,
      ...row,
      createdAt,
    });
  };

  beforeAll(async () => {
    h = await createE2eHarness();
    me = await h.auth('m09-me');
    other = await h.auth('m09-other');
    suspended = await h.auth('m09-suspended');
    await h.connection
      .collection('users')
      .updateOne({ _id: oid(suspended) }, { $set: { accStatus: 0 } });
    await h.app.get(UserService).syncCanonicalUserCache(suspended.mongoId);

    const rows = await h.connection
      .collection('gameModes')
      .find({ identity: { $in: ['DriftDual', 'Eliminate', 'FreeToPlay'] } })
      .project({ _id: 1, identity: 1 })
      .toArray();
    modes = Object.fromEntries(
      rows.map((r) => [r.identity as string, r._id as Types.ObjectId]),
    );

    const calendar = await h.app
      .get(RemoteConfigService)
      .getActive('season_calendar');
    s1 = h.app.get(ClockService).seasonBounds(1, calendar.payload.seasons);
  }, 180000);

  afterAll(async () => {
    const users = [oid(me), oid(other), oid(suspended)];
    await h.connection
      .collection('match-player-data')
      .deleteMany({ userId: { $in: users } })
      .catch(() => undefined);
    await h.connection
      .collection('match-history')
      .deleteMany({ _id: { $in: matchIds } })
      .catch(() => undefined);
    await h.connection
      .collection('wallet_transactions')
      .deleteMany({ userId: { $in: users } })
      .catch(() => undefined);
    for (const c of ['reward_grants', 'user_name_history']) {
      await h.connection
        .collection(c)
        .deleteMany({ userId: { $in: users } })
        .catch(() => undefined);
    }
    await closeHarness(h);
  }, 180000);

  it('own profile: read model with Player ID, level, rank + sub-tier, Fortune and balances', async () => {
    // Fortune counts RC earned by play only; a refund and a spend do not move it.
    await h.connection.collection('wallet_transactions').insertMany([
      {
        userId: oid(me),
        currency: 'RC',
        direction: 'CREDIT',
        amount: 40,
        source: 'mission',
        createdAt: new Date(),
      },
      {
        userId: oid(me),
        currency: 'RC',
        direction: 'CREDIT',
        amount: 50,
        source: 'milestone',
        createdAt: new Date(),
      },
      {
        userId: oid(me),
        currency: 'RC',
        direction: 'CREDIT',
        amount: 25,
        source: 'refund',
        createdAt: new Date(),
      },
      {
        userId: oid(me),
        currency: 'RC',
        direction: 'DEBIT',
        amount: 10,
        source: 'store',
        createdAt: new Date(),
      },
      {
        userId: oid(me),
        currency: 'RG',
        direction: 'CREDIT',
        amount: 500,
        source: 'iap',
        createdAt: new Date(),
      },
    ]);

    const res = await get(me, `/profile/${me.playerId}`).expect(200);
    const d = res.body.data;
    const u = await h.connection.collection('users').findOne({ _id: oid(me) });
    expect(d.player_id).toBe(me.playerId);
    expect(d.player_id).toMatch(/^\d{10}$/);
    expect(d.username).toBe(u?.firstName);
    expect(d.is_self).toBe(true);
    expect(d.level.level).toBe(u?.level);
    expect(typeof d.rank.name).toBe('string');
    expect(d.rank.sub_tier).toBeGreaterThanOrEqual(0);
    expect(d.fortune).toBe(90);
    expect(d.balances).toEqual({ rc: u?.totalRc ?? 0, rg: u?.totalRg ?? 0 });
  });

  it("another Captain's profile: Fortune public, no balances", async () => {
    const res = await get(other, `/profile/${me.playerId}`).expect(200);
    expect(res.body.data.is_self).toBe(false);
    expect(res.body.data.fortune).toBe(90);
    expect(res.body.data.balances).toBeNull();
    expect(res.body.data.rename_cards).toBeNull();
  });

  it("another Captain's CAR view: their selected car's plate, as their Garage shows it (Profile #7)", async () => {
    const loadout = (await get(me, '/inventory/user/loadout').expect(200)).body
      .data;
    const selected = loadout.cars.find(
      (c: { carSkinAssetId: number }) =>
        c.carSkinAssetId === loadout.selectedCar.carSkinAssetId,
    );
    const car = (await get(other, `/profile/${me.playerId}`).expect(200)).body
      .data.car;
    expect(car.skin_id).toBe(loadout.selectedCar.carSkinAssetId);
    expect(car.plate).toEqual(
      selected
        ? {
            display: selected.plate.display,
            country: selected.plate.country,
            is_default: selected.plate.isDefault,
          }
        : null,
    );
  });

  // BF37 (Kanak §121): the count is the RNC-001 stack on the player inventory
  // (M21, Maulik §38/§40); grants and renames change it through their own
  // paths, so the case drives those paths instead of writing raw rows.
  it('Rename Cards (owner only): the free card + RNC grants − renames made', async () => {
    const cards = async (viewer: GuestSession = me) =>
      (await get(viewer, `/profile/${me.playerId}`).expect(200)).body.data
        .rename_cards as number | null;
    // the starter card every account gets (Authentication #17)
    expect(await cards()).toBe(1);

    // the Player Level 12 Rename Card (Level Rewards #1), as the level-up
    // grants its item; a retry of the same grant key adds nothing
    const l12 = {
      userId: me.mongoId,
      kind: RewardGrantKind.LEVEL_UP,
      grantKey: `level_up:${me.mongoId}:12:m09e2e`,
      rc: null,
      item: { itemCode: 'RNC-001', consumable: true },
      meta: { level: 12 },
    };
    await h.app.get(RewardGrantService).grant(l12);
    expect(await cards()).toBe(2);
    await h.app.get(RewardGrantService).grant(l12);
    expect(await cards()).toBe(2);

    // a rename uses one (STO-27, Authentication #17-18)
    await request(h.server)
      .post('/profile/rename')
      .set(h.authHeader(me.accessToken))
      .send({ username: `Rn_${me.playerId}` })
      .expect(200);
    expect(await cards()).toBe(1);

    // owner only: another Captain never sees the count
    expect(await cards(other)).toBeNull();
  });

  it('STO-27 rename: one Rename Card per change, unique, old names reserved (Authentication #17-18)', async () => {
    const post = (s: GuestSession, username: string) =>
      request(h.server)
        .post('/profile/rename')
        .set(h.authHeader(s.accessToken))
        .send({ username });
    const code = (res: request.Response) =>
      (res.body.code ?? res.body.message?.code) as string;
    const nameOf = async (s: GuestSession) =>
      (await h.connection.collection('users').findOne({ _id: oid(s) }))
        ?.firstName as string;

    // a generated Guest# name sent back is unchanged (checked before the rules)
    expect(code(await post(me, await nameOf(me)).expect(400))).toBe(
      'USERNAME_UNCHANGED',
    );
    // names that follow the rules (3-16, letters / numbers / _; Guest# names don't), as if chosen earlier
    for (const [s, name] of [
      [me, `Cap_${me.playerId}`],
      [other, `Rival_${other.playerId}`],
    ] as const) {
      await h.connection
        .collection('users')
        .updateOne({ _id: oid(s) }, { $set: { firstName: name } });
    }
    const before = await nameOf(me);
    const otherName = await nameOf(other);

    // the legacy PATCH keeps the name: unchanged is fine, a new one needs a card
    await request(h.server)
      .patch('/user/update')
      .set(h.authHeader(me.accessToken))
      .send({ firstName: before })
      .expect(200);
    const patch = await request(h.server)
      .patch('/user/update')
      .set(h.authHeader(me.accessToken))
      .send({ firstName: `Free${me.playerId}` })
      .expect(409);
    expect(code(patch)).toBe('RENAME_CARD_REQUIRED');

    expect(code(await post(me, 'a#b').expect(400))).toBe('USERNAME_INVALID');
    expect(code(await post(me, before).expect(400))).toBe('USERNAME_UNCHANGED');
    expect(code(await post(me, otherName.toUpperCase()).expect(409))).toBe(
      'USERNAME_TAKEN',
    );

    const fresh = `F_${me.playerId}`;
    const ok = await post(me, `  F_${me.playerId} `).expect(200);
    expect(ok.body.data.first_name).toBe(fresh);
    expect(ok.body.data.rename_cards).toBe(0);
    expect(await nameOf(me)).toBe(fresh);
    const view = await get(me, `/profile/${me.playerId}`).expect(200);
    expect(view.body.data.username).toBe(fresh);
    expect(
      await h.connection
        .collection('user_name_history')
        .findOne({ userId: oid(me), name: before }),
    ).not.toBeNull();

    expect(code(await post(me, `Hawk${me.playerId}`).expect(409))).toBe(
      'NO_RENAME_CARD',
    );
    // the old name stays reserved for its owner
    expect(code(await post(other, before).expect(409))).toBe('USERNAME_TAKEN');
  });

  it('INV-07 live name check: GET /profile/names/available uses the rename rules, no card used', async () => {
    const check = (s: GuestSession, username?: string) =>
      request(h.server)
        .get('/profile/names/available')
        .query(username === undefined ? {} : { username })
        .set(h.authHeader(s.accessToken));
    const view = async (s: GuestSession, username: string) =>
      (await check(s, username).expect(200)).body.data as {
        username: string;
        available: boolean;
        code: string | null;
      };
    const nameOf = async (s: GuestSession) =>
      (await h.connection.collection('users').findOne({ _id: oid(s) }))
        ?.firstName as string;
    const active = await nameOf(me);
    const otherName = await nameOf(other);
    const cards = async () =>
      (await get(me, `/profile/${me.playerId}`).expect(200)).body.data
        .rename_cards as number;
    const cardsBefore = await cards();

    expect(await view(me, active)).toEqual({
      username: active,
      available: false,
      code: 'USERNAME_UNCHANGED',
    });
    expect((await view(me, 'a#b')).code).toBe('USERNAME_INVALID');
    expect((await view(me, 'ab')).code).toBe('USERNAME_INVALID');
    expect((await view(me, otherName.toUpperCase())).code).toBe(
      'USERNAME_TAKEN',
    );
    // the rename test's old name (Cap_<id>) stays reserved for its owner only
    expect((await view(other, `Cap_${me.playerId}`)).code).toBe(
      'USERNAME_TAKEN',
    );
    // a free name, trimmed like the rename
    const free = `Hawk${me.playerId}`;
    expect(await view(me, `  ${free} `)).toEqual({
      username: free,
      available: true,
      code: null,
    });
    // read only: no card used, the name not taken
    expect(await cards()).toBe(cardsBefore);
    expect(await nameOf(me)).toBe(active);
    // the query is checked like any request
    await check(me).expect(400);
    await request(h.server)
      .get('/profile/names/available')
      .query({ username: free, extra: 1 })
      .set(h.authHeader(me.accessToken))
      .expect(400);
  });

  it.each([
    ['unknown', '0000000001'],
    ['malformed', 'SULTAN-123'],
  ])('%s id → 404 PROFILE_UNAVAILABLE (SOC-04)', async (_label, pid) => {
    const res = await get(me, `/profile/${pid}`).expect(404);
    expect(res.body.code ?? res.body.message?.code).toBe('PROFILE_UNAVAILABLE');
    await get(me, `/profile/${pid}/stats?mode=duel`).expect(404);
  });

  it('a suspended account reads Profile unavailable', async () => {
    const res = await get(me, `/profile/${suspended.playerId}`).expect(404);
    expect(JSON.stringify(res.body)).toContain('PROFILE_UNAVAILABLE');
  });

  it('Statistics: ranked matches only, wins, win rate, streaks, bests; public', async () => {
    const t = Date.now();
    // newest first: W, W, L, W (custom room win must not count)
    await addMatch(me, 'DriftDual', {
      position: 1,
      driftScore: 8000,
      longestDriftTime: 12.4,
      createdAt: new Date(t - 1000),
    });
    await addMatch(me, 'DriftDual', {
      position: 1,
      driftScore: 7000,
      longestDriftTime: 52.04,
      createdAt: new Date(t - 2000),
    });
    await addMatch(me, 'DriftDual', {
      position: 2,
      driftScore: 9000,
      createdAt: new Date(t - 3000),
    });
    await addMatch(me, 'DriftDual', {
      position: 1,
      createdAt: new Date(t - 4000),
    });
    await addMatch(me, 'DriftDual', {
      position: 1,
      roomType: CREATED,
      driftScore: 99999,
      createdAt: new Date(t - 5000),
    });

    const res = await get(
      other,
      `/profile/${me.playerId}/stats?mode=duel&season=all`,
    ).expect(200);
    expect(res.body.data).toMatchObject({
      mode: 'duel',
      season: null,
      matches: 4,
      wins: 3,
      win_rate: 75,
      streak_current: 2,
      streak_best: 2,
      high_score: 9000,
      longest_drift_s: 52,
      positions: null,
    });
    expect(Object.keys(res.body.data)).not.toContain('losses');
    // SOC-06d: the current season, then past seasons played, newest first (none before Season 1 / in the future)
    const calendar = await h.app
      .get(RemoteConfigService)
      .getActive('season_calendar');
    const current = h.app
      .get(ClockService)
      .seasonIndex(calendar.payload.seasons);
    expect(res.body.data.seasons).toEqual(
      current > 0 ? [{ season_id: current, name: null, current: true }] : [],
    );
  });

  it('Statistics: Elimination positions and the season window', async () => {
    const inS1 = new Date(s1.start.getTime() + 3600_000);
    const beforeS1 = new Date(s1.start.getTime() - 3600_000);
    for (const p of [1, 2, 2, 5]) {
      await addMatch(me, 'Eliminate', { position: p, createdAt: inS1 });
    }
    await addMatch(me, 'Eliminate', { position: 3, createdAt: beforeS1 });

    const season = await get(
      me,
      `/profile/${me.playerId}/stats?mode=elimination&season=1`,
    ).expect(200);
    expect(season.body.data).toMatchObject({
      season: 1,
      matches: 4,
      wins: 1,
      win_rate: 25,
      top3_rate: 75,
    });
    expect(season.body.data.positions).toEqual([
      { position: 1, count: 1 },
      { position: 2, count: 2 },
      { position: 3, count: 0 },
      { position: 4, count: 0 },
      { position: 5, count: 1 },
    ]);

    const all = await get(
      me,
      `/profile/${me.playerId}/stats?mode=elimination`,
    ).expect(200);
    expect(all.body.data.matches).toBe(5);
  });

  it('Statistics are read-only: unknown query fields and writes are refused', async () => {
    await get(me, `/profile/${me.playerId}/stats?mode=duel&wins=99`).expect(
      400,
    );
    await get(me, `/profile/${me.playerId}/stats?mode=ranked`).expect(400);
    await request(h.server)
      .post(`/profile/${me.playerId}/stats`)
      .set(h.authHeader(me.accessToken))
      .send({ wins: 99 })
      .expect(404);
  });

  it('Match History: own only, newest first, FRIENDLY custom rows, Match Abandoned', async () => {
    // after the season-window rows above (season 1 is in the future)
    const t = s1.end.getTime() + 86_400_000;
    await addMatch(me, 'Eliminate', {
      position: 1,
      driftScore: 18000,
      longestDriftTime: 45,
      topSpeed: 173,
      rankXP: 62,
      coins: 22,
      createdAt: new Date(t),
    });
    await addMatch(me, 'Eliminate', {
      position: 3,
      dnfReason: 2,
      rankXP: -30,
      createdAt: new Date(t - 1000),
    });
    await addMatch(me, 'Eliminate', {
      position: 2,
      roomType: CREATED,
      driftScore: 13800,
      rankXP: 5,
      coins: 3,
      createdAt: new Date(t - 2000),
    });

    const mm = await get(me, '/profile/history?mode=elimination').expect(200);
    expect(mm.body.data.source).toBe('matchmaking');
    expect(mm.body.data.rows[0]).toMatchObject({
      result: 'win',
      drift_pts: 18000,
      rxp: 62,
      rc: 22,
      friendly: false,
    });
    expect(mm.body.data.rows[1]).toMatchObject({
      result: 'abandoned',
      drift_pts: null,
      rxp: -30,
      rc: null,
    });
    expect(
      mm.body.data.rows.some((r: { friendly: boolean }) => r.friendly),
    ).toBe(false);

    const cr = await get(
      me,
      '/profile/history?mode=elimination&source=custom',
    ).expect(200);
    expect(cr.body.data.rows).toHaveLength(1);
    expect(cr.body.data.rows[0]).toMatchObject({
      friendly: true,
      rxp: null,
      rc: null,
      position: 2,
    });

    // `other` sees only their own (empty) history; there is no id parameter.
    const theirs = await get(other, '/profile/history?mode=elimination').expect(
      200,
    );
    expect(theirs.body.data.rows).toHaveLength(0);
    await get(
      other,
      `/profile/history?mode=elimination&playerId=${me.playerId}`,
    ).expect(400);

    // Stats & History #7 (2026-11-06): any Captain reads another Captain's history, read-only, same rows
    const mine = await get(
      other,
      `/profile/${me.playerId}/history?mode=elimination`,
    ).expect(200);
    expect(mine.body.data.rows).toEqual(mm.body.data.rows);
    const mineCr = await get(
      other,
      `/profile/${me.playerId}/history?mode=elimination&source=custom`,
    ).expect(200);
    expect(mineCr.body.data.rows).toEqual(cr.body.data.rows);
    await get(other, '/profile/9999999999/history?mode=duel').expect(404);
    await get(other, `/profile/${me.playerId}/history?mode=race`).expect(400);
  });

  it('Match History keeps the last 50', async () => {
    const t = Date.now() - 86_400_000;
    for (let i = 0; i < 55; i += 1) {
      await addMatch(other, 'DriftDual', {
        position: 2,
        createdAt: new Date(t - i * 1000),
      });
    }
    const res = await get(other, '/profile/history?mode=duel').expect(200);
    expect(res.body.data.rows).toHaveLength(50);
    expect(res.body.data.rows[0].result).toBe('loss');
  });

  it("legacy GET /match-player-data/user refuses another player's history (owner only)", async () => {
    const res = await get(
      other,
      `/match-player-data/user?room_type=0&game_mode=1&playerId=${me.playerId}`,
    ).expect(403);
    expect(JSON.stringify(res.body)).toContain('HISTORY_OWNER_ONLY');
    await get(
      me,
      `/match-player-data/user?room_type=0&game_mode=1&playerId=${me.playerId}`,
    ).expect(200);
  });

  it('legacy GET /match-player-data/user-stats gives the same numbers as the read model', async () => {
    const legacy = await get(
      other,
      `/match-player-data/user-stats?game_mode=1&playerId=${me.playerId}`,
    ).expect(200);
    const now = await get(
      other,
      `/profile/${me.playerId}/stats?mode=duel`,
    ).expect(200);
    expect(legacy.body.totalMatches).toBe(now.body.data.matches);
    expect(legacy.body.totalWins).toBe(now.body.data.wins);
  });
});
