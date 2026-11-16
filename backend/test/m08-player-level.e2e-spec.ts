/**
 * M08 Player Level against the development Mongo (GDD Level Rewards, FINAL
 * 2026-10-23; decision A5):
 * - a player at L49 with 4,899 of the 4,900 LXP to L50 gets an LXP grant →
 *   L50, +50 RC level-up milestone in the ledger (× Prosperity), the L50 item
 *   (set car, placeholder CAR-TBD-L50 → `pending_catalog`), isMaxLevel, and
 *   the LXP row only adds the 1 LXP left to the cap;
 * - a further LXP grant leaves totalXp at 122,500 (no ledger row, no RC);
 * - L11 → L12 grants the Rename Card RNC-001 (consumable) + 50 RC;
 * - `GET /playerlevel/findall` serves the 50-level table (curve, items,
 *   placeholders flagged) and `GET /user/find` shows 'Max level';
 * - T35: `level_rewards` validates the GDD table, refuses a GDD column edit,
 *   and only Design (+ Admin) may draft it.
 * The level service is called through the LXP ledger grant (the match settle
 * trigger is G01/G06, paused). Config reads of `economy` / `level_rewards`
 * are stubbed with the GDD defaults; nothing is written to config. Guests,
 * their grants, level rows and ledger rows are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m08-player-level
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
import { ECONOMY_DEFAULTS } from '../src/modules/config/keys/economy.schema';
import { LEVEL_REWARDS_DEFAULTS } from '../src/modules/config/keys/level-rewards.schema';
import { ServerAnalyticsService } from '../src/modules/analytics/server-analytics.service';
import { WalletService } from '../src/modules/wallet/wallet.service';
import { UserService } from '../src/modules/user/user.service';
import { LedgerAsset, WalletSource } from '../src/modules/wallet/types/wallet.type';

const LIVE_OPS = 2;
const DESIGN = 3;
const L49 = 117_600;
const L50 = 122_500;

describe('M08 Player Level (e2e)', () => {
  let h: E2eHarness;
  let player: GuestSession;
  let renamer: GuestSession;
  let liveOps: GuestSession;
  let design: GuestSession;
  let configSpy: jest.SpyInstance;
  const events: { name: string; userId: string; params: unknown }[] = [];
  let unsubscribe: () => void;

  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const user = (s: GuestSession) =>
    h.connection.collection('users').findOne({ _id: oid(s) });
  const ledger = (s: GuestSession) =>
    h.connection
      .collection('wallet_transactions')
      .find({ userId: oid(s) })
      .sort({ _id: 1 })
      .toArray();
  const pays = (row: Record<string, unknown>) =>
    row.amount ===
    Math.floor(Number(row.base) * Number(row.prosperityIndex ?? 1) + 1e-9);
  const setLevel = async (s: GuestSession, level: number, totalXp: number, levelTarget: number) => {
    await h.connection
      .collection('users')
      .updateOne({ _id: oid(s) }, { $set: { level, totalXp, levelTarget, isMaxLevel: false } });
    await h.app.get(UserService).syncCanonicalUserCache(s.mongoId);
  };
  let n = 0;
  const grantLxp = (s: GuestSession, amount: number) =>
    h.app.get(WalletService).grant({
      userId: s.mongoId,
      asset: LedgerAsset.LXP,
      amount,
      source: WalletSource.MATCH,
      idempotencyKey: `m08-e2e:${s.mongoId}:${++n}`,
      referenceType: 'm08_e2e',
      referenceId: String(n),
    });

  beforeAll(async () => {
    h = await createE2eHarness();
    player = await h.auth('m08-player');
    renamer = await h.auth('m08-renamer');
    liveOps = await h.auth('m08-liveops');
    design = await h.auth('m08-design');
    for (const [s, role] of [
      [liveOps, LIVE_OPS],
      [design, DESIGN],
    ] as const) {
      await h.connection.collection('users').updateOne({ _id: oid(s) }, { $set: { role } });
    }

    const config = h.app.get(RemoteConfigService);
    const get = config.get.bind(config) as (key: string) => Promise<unknown>;
    configSpy = jest.spyOn(config, 'get').mockImplementation((async (key: string) =>
      key === 'economy'
        ? ECONOMY_DEFAULTS
        : key === 'level_rewards'
          ? LEVEL_REWARDS_DEFAULTS
          : get(key)) as typeof config.get);

    unsubscribe = h.app.get(ServerAnalyticsService).registerSink((e) => void events.push(e));
  }, 180000);

  afterAll(async () => {
    unsubscribe?.();
    configSpy?.mockRestore();
    jest.restoreAllMocks();
    await h.connection
      .collection('wallet_transactions')
      .deleteMany({ userId: { $in: [oid(player), oid(renamer)] } })
      .catch(() => undefined);
    await closeHarness(h);
  }, 180000);

  it('L49 + (needed − 1) LXP, then an LXP grant → L50, +50 RC in the ledger, L50 item, isMaxLevel', async () => {
    await setLevel(player, 49, L50 - 1, L50);

    const lxp = await grantLxp(player, 50);
    // Only the 1 LXP left to the cap is added (LXP stops at Level 50).
    expect(lxp.granted).toBe(1);

    expect(await user(player)).toMatchObject({
      level: 50,
      totalXp: L50,
      levelTarget: L50,
      isMaxLevel: true,
    });

    const rows = await ledger(player);
    const lxpRow = rows.find((r) => r.currency === 'LXP');
    expect(lxpRow).toMatchObject({ amount: 1, base: 50, meta: { level_cap: true } });
    const rc = rows.filter((r) => r.referenceType === 'level_up');
    expect(rc).toHaveLength(1);
    expect(rc[0]).toMatchObject({
      currency: 'RC',
      direction: 'CREDIT',
      source: 'milestone',
      base: 50,
      idempotencyKey: `level_up:${player.mongoId}:50`,
    });
    expect(pays(rc[0])).toBe(true);

    const grants = await h.connection
      .collection('reward_grants')
      .find({ userId: oid(player), kind: 'level_up', 'meta.level': { $gt: 1 } })
      .toArray();
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({
      status: 'complete',
      meta: { level: 50, category: 'car', rarity: 'royal', placeholder: true },
      // Set 5 Royal car model TBD (Open Item #2): kept for the catalog backfill.
      item: { itemCode: 'CAR-TBD-L50', status: 'pending_catalog' },
    });

    const progress = await h.connection
      .collection('level-progress')
      .find({ userId: oid(player) })
      .toArray();
    expect(progress).toEqual([
      expect.objectContaining({ prevLevel: 49, currentLevel: 50, itemCode: 'CAR-TBD-L50' }),
    ]);
    expect(events.filter((e) => e.name === 'level_up' && e.userId === player.mongoId)).toEqual([
      expect.objectContaining({ params: { level: 50, lxp_total: L50 } }),
    ]);

    const popup = await request(h.server)
      .get('/level-progress/user/popup')
      .set(h.authHeader(player.accessToken));
    expect(popup.status).toBe(200);
    expect(popup.body.data).toMatchObject({
      current_level: 50,
      item_code: 'CAR-TBD-L50',
      is_max_level: true,
    });
  });

  it('a further LXP grant leaves totalXp unchanged (no ledger row, no RC)', async () => {
    const before = await ledger(player);
    const lxp = await grantLxp(player, 500);
    expect(lxp.granted).toBe(0);
    expect(await user(player)).toMatchObject({ level: 50, totalXp: L50, isMaxLevel: true });
    expect(await ledger(player)).toHaveLength(before.length);

    const me = await request(h.server)
      .get('/user/find')
      .set(h.authHeader(player.accessToken));
    expect(me.status).toBe(200);
    expect(me.body.data).toMatchObject({
      level: 50,
      totalXp: L50,
      is_max_level: true,
      xpFillImage_Percentage: 1,
      currentBase_XP: L50,
    });
  });

  it('L11 → L12 grants the Rename Card RNC-001 (consumable) + 50 RC', async () => {
    await setLevel(renamer, 11, 6599, 6600);
    await grantLxp(renamer, 1);
    expect(await user(renamer)).toMatchObject({ level: 12, totalXp: 6600, levelTarget: 7800, isMaxLevel: false });

    const grant = await h.connection
      .collection('reward_grants')
      .findOne({
        userId: oid(renamer),
        kind: 'level_up',
        'meta.level': { $gt: 1 }, // L1 is granted at sign-up (M15)
      });
    expect(grant).toMatchObject({
      grantKey: `level_up:${renamer.mongoId}:12`,
      meta: { level: 12, category: 'rename_card', rarity: 'utility', placeholder: false },
      rc: { base: 50 },
    });
    // No RNC catalog row yet (Rename Card is M21): recorded for the backfill.
    expect(grant!.item).toMatchObject({ itemCode: 'RNC-001', status: 'pending_catalog' });
    const rc = (await ledger(renamer)).filter((r) => r.referenceType === 'level_up');
    expect(rc).toHaveLength(1);
  });

  it('GET /playerlevel/findall: 50 levels, 100 × N curve, placeholders flagged, level-up RC', async () => {
    const res = await request(h.server)
      .get('/playerlevel/findall')
      .set(h.authHeader(player.accessToken));
    expect(res.status).toBe(200);
    const rows = res.body.data as Record<string, unknown>[];
    expect(rows).toHaveLength(50);
    expect(rows[0]).toMatchObject({ level: 1, requiredXp: 0, level_up_rc: 0, category: 'decals' });
    expect(rows[11]).toMatchObject({ level: 12, item_id: 'RNC-001', placeholder: false, requiredXp: 6600 });
    expect(rows[48]).toMatchObject({ level: 49, requiredXp: L49, lxp_from_previous: 4800 });
    expect(rows[49]).toMatchObject({
      level: 50,
      requiredXp: L50,
      item_id: 'CAR-TBD-L50',
      placeholder: true,
      rarity: 'royal',
      star: true,
      level_up_rc: 50,
      is_max_level: true,
    });
  });

  it('T35: level_rewards validates the GDD table; GDD columns are read-only; Design (+ Admin) edits', async () => {
    const as = (s: GuestSession) => h.authHeader(s.accessToken);
    const ok = await request(h.server)
      .post('/config/admin/level_rewards/validate')
      .set(as(design))
      .send({ payload: LEVEL_REWARDS_DEFAULTS });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ valid: true });

    const realId = structuredClone(LEVEL_REWARDS_DEFAULTS);
    Object.assign(realId.levels[12], { item_id: 'NFR-021', placeholder: false });
    const ok2 = await request(h.server)
      .post('/config/admin/level_rewards/validate')
      .set(as(design))
      .send({ payload: realId });
    expect(ok2.body.data.valid).toBe(true);

    const gddEdit = structuredClone(LEVEL_REWARDS_DEFAULTS);
    Object.assign(gddEdit.levels[4], { rarity: 'rare' });
    const bad = await request(h.server)
      .post('/config/admin/level_rewards/validate')
      .set(as(design))
      .send({ payload: gddEdit });
    expect(bad.body.data.valid).toBe(false);

    const wrongEditor = await request(h.server)
      .post('/config/admin/level_rewards/drafts')
      .set(as(liveOps))
      .send({ payload: LEVEL_REWARDS_DEFAULTS });
    expect(wrongEditor.status).toBe(403);
    const players = await request(h.server)
      .post('/config/admin/level_rewards/validate')
      .set(as(player))
      .send({ payload: LEVEL_REWARDS_DEFAULTS });
    expect(players.status).toBe(403);
  });
});
