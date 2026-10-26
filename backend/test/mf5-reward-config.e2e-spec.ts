/**
 * MF5 reward config against the development Mongo (GDD accepted 2026-10-24):
 * - achievements: ACH-002 streak 3 → Bronze + Silver = TTL-019/020 + 2 × 100 RC
 *   (ledger source milestone, × Prosperity), once per (player, achievement, tier);
 * - rank: Saqr in season 1 → 200 RC + NFR-013; Saqr again in season 2
 *   (re-climb after the soft reset) → 200 RC, no second item;
 * - missions: daily Hard 35 RC, weekly Medium 55 RC (source mission), once
 *   per mission window; analytics EV-010 / EV-023;
 * - season-end trail: highest rank Ameer → the season's Ameer trail, Salik
 *   none, one run per season;
 * - T35: `ach_defs`, `season_trails`, `economy`, `mission_boards` validate
 *   the GDD values; Live Ops cannot draft `ach_defs` or `mission_boards`,
 *   Design cannot draft `season_trails`.
 * The services are called directly (the match-settle triggers are G01/G06,
 * paused). Config reads are stubbed, so the dev config is not changed. The
 * season-end run uses season 90 (no real players). Guests, their grants,
 * ledger rows, rank states and the season-90 run are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=mf5-reward-config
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
import { ECONOMY_DEFAULTS } from '../src/modules/config/keys/economy.schema';
import { ACH_DEFS_DEFAULTS } from '../src/modules/config/keys/ach-defs.schema';
import { SEASON_CALENDAR_DEFAULTS } from '../src/modules/config/keys/season-calendar.schema';
import { MISSION_BOARDS_DEFAULTS } from '../src/modules/config/keys/mission-boards.schema';
import { ServerAnalyticsService } from '../src/modules/analytics/server-analytics.service';
import { AchievementRewardService } from '../src/modules/reward-grant/achievement-reward.service';
import { RankRewardService } from '../src/modules/reward-grant/rank-reward.service';
import { MissionRewardService } from '../src/modules/reward-grant/mission-reward.service';
import { SeasonTrailService } from '../src/modules/player-rank-state/season-trail.service';
import { PlayerRankNo } from '../src/modules/user/schemas/user.schema';
import {
  MissionDifficulty,
  MissionType,
} from '../src/modules/mission/types/mission.type';

const LIVE_OPS = 2;
const DESIGN = 3;
const TEST_SEASON = 90;
const TRAILS = {
  season_id: TEST_SEASON,
  trails: {
    saqr: 'TRL-901',
    fursan: 'TRL-902',
    ameer: 'TRL-903',
    malik: 'TRL-904',
    sultan_x: 'TRL-905',
  },
};

describe('MF5 reward config (e2e)', () => {
  let h: E2eHarness;
  let player: GuestSession;
  let salik: GuestSession;
  let liveOps: GuestSession;
  let design: GuestSession;
  let configSpy: jest.SpyInstance;
  const events: { name: string; userId: string; params: unknown }[] = [];
  let unsubscribe: () => void;

  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const ledger = (s: GuestSession) =>
    h.connection
      .collection('wallet_transactions')
      .find({ userId: oid(s) })
      .sort({ _id: 1 })
      .toArray();
  /** granted = floor(base × index) per the ledger row (H-#4). */
  const pays = (row: Record<string, unknown>) =>
    row.amount ===
    Math.floor(Number(row.base) * Number(row.prosperityIndex) + 1e-9);

  beforeAll(async () => {
    h = await createE2eHarness();
    player = await h.auth('mf5-player');
    salik = await h.auth('mf5-salik');
    liveOps = await h.auth('mf5-liveops');
    design = await h.auth('mf5-design');
    for (const [s, role] of [
      [liveOps, LIVE_OPS],
      [design, DESIGN],
    ] as const) {
      await h.connection
        .collection('users')
        .updateOne({ _id: oid(s) }, { $set: { role } });
    }

    // GDD values for the MF5 keys, whatever dev holds; nothing is written.
    const config = h.app.get(RemoteConfigService);
    const get = config.get.bind(config) as (key: string) => Promise<unknown>;
    configSpy = jest.spyOn(config, 'get').mockImplementation((async (
      key: string,
    ) =>
      key === 'economy'
        ? ECONOMY_DEFAULTS
        : key === 'ach_defs'
          ? ACH_DEFS_DEFAULTS
          : key === 'season_trails'
            ? { seasons: [TRAILS] }
            : key === 'season_calendar'
              ? SEASON_CALENDAR_DEFAULTS
              : get(key)) as typeof config.get);

    unsubscribe = h.app
      .get(ServerAnalyticsService)
      .registerSink((e) => void events.push(e));
  }, 180000);

  afterAll(async () => {
    unsubscribe?.();
    configSpy?.mockRestore();
    jest.restoreAllMocks();
    // Not in the generic cleanup list.
    await h.connection
      .collection('wallet_transactions')
      .deleteMany({ userId: { $in: [oid(player), oid(salik)] } })
      .catch(() => undefined);
    await h.connection
      .collection('reward_season_runs')
      .deleteMany({ seasonId: TEST_SEASON })
      .catch(() => undefined);
    await closeHarness(h);
  }, 180000);

  it('ACH-002 streak 3: Bronze + Silver = TTL-019/TTL-020 + 2 × 100 RC (milestone), once per tier', async () => {
    const svc = h.app.get(AchievementRewardService);
    const first = await svc.grantForTotal(player.mongoId, 'ACH-002', 3);
    expect(first.map((g) => [g.tier, g.titleId, g.created])).toEqual([
      [1, 'TTL-019', true],
      [2, 'TTL-020', true],
    ]);
    const again = await svc.grantForTotal(player.mongoId, 'ACH-002', 3);
    expect(again.every((g) => !g.created)).toBe(true);

    const rows = (await ledger(player)).filter(
      (r) => r.referenceType === 'achievement_tier',
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({
        currency: 'RC',
        direction: 'CREDIT',
        source: 'milestone',
        base: 100,
      });
      expect(pays(row)).toBe(true);
    }
    const grants = await h.connection
      .collection('reward_grants')
      .find({ userId: oid(player), kind: 'achievement_tier' })
      .toArray();
    expect(grants.map((g) => g.item.itemCode).sort()).toEqual([
      'TTL-019',
      'TTL-020',
    ]);
    expect(grants.every((g) => g.status === 'complete')).toBe(true);
    expect(
      events.filter(
        (e) => e.name === 'achievement_unlock' && e.userId === player.mongoId,
      ),
    ).toHaveLength(2);
  });

  it('rank: Saqr in season 1 → 200 RC + NFR-013; Saqr again in season 2 → 200 RC, no second item', async () => {
    const svc = h.app.get(RankRewardService);
    const s1 = await svc.onFullRankPromotion(
      player.mongoId,
      1,
      PlayerRankNo.SAQR,
    );
    const s1again = await svc.onFullRankPromotion(
      player.mongoId,
      1,
      PlayerRankNo.SAQR,
    );
    const s2 = await svc.onFullRankPromotion(
      player.mongoId,
      2,
      PlayerRankNo.SAQR,
    );
    expect(s1.rc).toMatchObject({ created: true, rc: { base: 200 } });
    expect(s1.item).toMatchObject({
      created: true,
      item: { itemCode: 'NFR-013' },
    });
    expect(s1again.rc.created).toBe(false);
    expect(s2.rc.created).toBe(true);
    expect(s2.item.created).toBe(false);

    const rows = (await ledger(player)).filter(
      (r) => r.referenceType === 'rank_promotion',
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.base === 200 && r.source === 'milestone')).toBe(
      true,
    );
    expect(
      await h.connection
        .collection('reward_grants')
        .countDocuments({ userId: oid(player), kind: 'rank_item' }),
    ).toBe(1);
  });

  it('missions: daily Hard 35 RC, weekly Medium 55 RC (source mission), once per window; EV-010', async () => {
    const svc = h.app.get(MissionRewardService);
    const daily = {
      seasonId: 1,
      missionId: 'D06-S1',
      type: MissionType.DAILY,
      difficulty: MissionDifficulty.HARD,
      windowKey: '2026-12-06',
    };
    const weekly = {
      seasonId: 1,
      missionId: 'W1-M1',
      type: MissionType.WEEKLY,
      difficulty: MissionDifficulty.MEDIUM,
      windowKey: '2026-W49',
    };
    await svc.grantMissionRc(player.mongoId, daily);
    await svc.grantMissionRc(player.mongoId, daily);
    await svc.grantMissionRc(player.mongoId, weekly);
    const rows = (await ledger(player)).filter((r) => r.source === 'mission');
    expect(rows.map((r) => r.base)).toEqual([35, 55]);
    expect(rows.every(pays)).toBe(true);
    expect(
      events
        .filter((e) => e.name === 'mission_event')
        .map((e) => (e.params as { difficulty: string }).difficulty),
    ).toEqual(['h', 'm']);
  });

  it('season end: highest rank Ameer → that season’s Ameer trail; Salik none; one run per season', async () => {
    const states = h.connection.collection('player-rank-state');
    for (const [s, peak] of [
      [player, PlayerRankNo.AMEER],
      [salik, PlayerRankNo.SALIK],
    ] as const) {
      await states.insertOne({
        userId: oid(s),
        seasonId: TEST_SEASON,
        rank: peak,
        subTier: 1,
        rankXp: 0,
        demotionShieldActive: false,
        duelWinStreak: 0,
        lastRankedMatchAt: null,
        lastDecayAt: null,
        placementRemaining: 0,
        peakRankThisSeason: peak,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
    const clock = h.app.get(ClockService);
    const { end } = clock.seasonBounds(
      TEST_SEASON,
      SEASON_CALENDAR_DEFAULTS.seasons,
    );
    const trails = h.app.get(SeasonTrailService);

    expect(
      (await trails.runSeasonEnd(TEST_SEASON, new Date(end.getTime() - 1)))
        .status,
    ).toBe('not_ended');
    const run = await trails.runSeasonEnd(TEST_SEASON, end);
    expect(run).toMatchObject({ status: 'done', eligible: 1, alreadyDone: false });
    expect(
      (await trails.runSeasonEnd(TEST_SEASON, end)) as { alreadyDone: boolean },
    ).toMatchObject({ alreadyDone: true });

    const grants = await h.connection
      .collection('reward_grants')
      .find({ kind: 'season_trail', 'meta.seasonId': TEST_SEASON })
      .toArray();
    expect(grants).toHaveLength(1);
    expect(String(grants[0].userId)).toBe(player.mongoId);
    expect(grants[0].item.itemCode).toBe('TRL-903');
    // No catalog row for TRL-903: recorded for the M15 backfill.
    expect(grants[0].item.status).toBe('pending_catalog');
  });

  it('T35: the GDD values validate; editors per key (Design → ach_defs, Live Ops → season_trails)', async () => {
    const as = (s: GuestSession) => h.authHeader(s.accessToken);
    for (const [key, payload] of [
      ['economy', ECONOMY_DEFAULTS],
      ['ach_defs', ACH_DEFS_DEFAULTS],
      ['season_trails', { seasons: [TRAILS] }],
      ['mission_boards', MISSION_BOARDS_DEFAULTS],
    ] as const) {
      const res = await request(h.server)
        .post(`/config/admin/${key}/validate`)
        .set(as(design))
        .send({ payload });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ valid: true });
    }

    const bad = await request(h.server)
      .post('/config/admin/ach_defs/validate')
      .set(as(design))
      .send({
        payload: {
          ...ACH_DEFS_DEFAULTS,
          achievements: ACH_DEFS_DEFAULTS.achievements.map((a, i) =>
            i === 1 ? { ...a, thresholds: [2, 3, 3, 7, 10] } : a,
          ),
        },
      });
    expect(bad.body.data.valid).toBe(false);

    // Daily win streaks are at most 3 (GDD 2026-10-26: D24-S2 / D52-S2 = 3).
    const streak4 = await request(h.server)
      .post('/config/admin/mission_boards/validate')
      .set(as(design))
      .send({
        payload: {
          passes: MISSION_BOARDS_DEFAULTS.passes.map((p, i) =>
            i === 0
              ? {
                  ...p,
                  missions: p.missions.map((m) =>
                    m.id === 'D24-S2' ? { ...m, target: 4 } : m,
                  ),
                }
              : p,
          ),
        },
      });
    expect(streak4.body.data.valid).toBe(false);
    expect(JSON.stringify(streak4.body.data.issues)).toMatch(/at most 3/);

    const wrongEditor = await request(h.server)
      .post('/config/admin/ach_defs/drafts')
      .set(as(liveOps))
      .send({ payload: ACH_DEFS_DEFAULTS });
    expect(wrongEditor.status).toBe(403);
    const wrongEditor2 = await request(h.server)
      .post('/config/admin/season_trails/drafts')
      .set(as(design))
      .send({ payload: { seasons: [TRAILS] } });
    expect(wrongEditor2.status).toBe(403);
    const wrongEditor3 = await request(h.server)
      .post('/config/admin/mission_boards/drafts')
      .set(as(liveOps))
      .send({ payload: MISSION_BOARDS_DEFAULTS });
    expect(wrongEditor3.status).toBe(403);

    const players = await request(h.server)
      .post('/config/admin/ach_defs/validate')
      .set(as(player))
      .send({ payload: ACH_DEFS_DEFAULTS });
    expect(players.status).toBe(403);
  });

  it('ADM-46 stats: Design reads tier counts (incl. this run’s ACH-002 tiers) and the titles missing from the catalog; players get 403', async () => {
    const res = await request(h.server)
      .get('/reward-grant/admin/achievement-stats')
      .set(h.authHeader(design.accessToken));
    expect(res.status).toBe(200);
    const data = res.body.data as {
      players: number;
      tier_rc: number;
      achievements: { id: string; tiers: { tier: number; players: number; title_id: string }[] }[];
      missing_titles: string[];
    };
    expect(data.players).toBeGreaterThan(0);
    expect(data.tier_rc).toBe(100);
    const ach2 = data.achievements.find((a) => a.id === 'ACH-002')!;
    expect(ach2.tiers.map((t) => t.title_id)).toEqual([
      'TTL-019',
      'TTL-020',
      'TTL-021',
      'TTL-022',
      'TTL-023',
    ]);
    expect(ach2.tiers[0].players).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(data.missing_titles)).toBe(true);

    const asPlayer = await request(h.server)
      .get('/reward-grant/admin/achievement-stats')
      .set(h.authHeader(player.accessToken));
    expect(asPlayer.status).toBe(403);
  });
});
