import { Types } from 'mongoose';
import {
  ECONOMY_DEFAULTS,
  type MissionRcTable,
} from '../config/keys/economy.schema';
import { ACH_DEFS_DEFAULTS } from '../config/keys/ach-defs.schema';
import { MISSION_BOARDS_DEFAULTS } from '../config/keys/mission-boards.schema';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { LedgerAsset, WalletSource } from '../wallet/types/wallet.type';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { MissionDifficulty, MissionType } from '../mission/types/mission.type';
import { AchievementTaskKey } from '../achievement/types/achievement.type';
import type {
  RewardGrantInsert,
  RewardGrantRow,
} from './repositories/reward-grant.repository';
import {
  RewardGrantItemStatus,
  RewardGrantKind,
  RewardGrantStatus,
} from './schemas/reward-grant.schema';
import { RewardGrantService } from './reward-grant.service';
import {
  AchievementRewardService,
  achievementTierKey,
  tiersReached,
} from './achievement-reward.service';
import {
  RankRewardService,
  rankItemKey,
  rankPromotionKey,
  trailTintFor,
} from './rank-reward.service';
import {
  missionClaimRcKey,
  MissionRewardService,
  riyadhDayKey,
} from './mission-reward.service';

const USER = new Types.ObjectId().toHexString();

/** Mongo-free stand-in: unique grantKey, like the real index. */
class MemoryGrantRepo {
  rows = new Map<string, RewardGrantRow>();

  async insertPending(data: RewardGrantInsert) {
    const existing = this.rows.get(data.grantKey);
    if (existing) return { row: structuredClone(existing), inserted: false };
    const row = {
      _id: new Types.ObjectId().toHexString(),
      userId: data.userId,
      kind: data.kind,
      grantKey: data.grantKey,
      status: RewardGrantStatus.PENDING,
      rc:
        data.rcBase !== null
          ? {
              base: data.rcBase,
              granted: null,
              prosperityIndex: null,
              transactionId: null,
            }
          : null,
      item: data.itemCode
        ? {
            itemCode: data.itemCode,
            status: RewardGrantItemStatus.PENDING,
            assetType: null,
            assetId: null,
          }
        : null,
      meta: data.meta,
    } as unknown as RewardGrantRow;
    this.rows.set(data.grantKey, row);
    return { row: structuredClone(row), inserted: true };
  }
  async findByKey(key: string) {
    return this.rows.get(key) ?? null;
  }
  async findByUser() {
    return [...this.rows.values()];
  }
  async hasItem(userId: string, itemCode: string, exceptKey: string) {
    return [...this.rows.values()].some(
      (r) =>
        String(r.userId) === userId &&
        r.grantKey !== exceptKey &&
        r.item?.itemCode === itemCode &&
        [
          RewardGrantItemStatus.GRANTED,
          RewardGrantItemStatus.PENDING_CATALOG,
        ].includes(r.item.status),
    );
  }
  private byId(id: unknown) {
    return [...this.rows.values()].find((r) => String(r._id) === String(id))!;
  }
  async setRc(id: unknown, rc: RewardGrantRow['rc']) {
    this.byId(id).rc = rc;
  }
  async setItem(id: unknown, item: RewardGrantRow['item']) {
    this.byId(id).item = item;
  }
  async complete(id: unknown) {
    const row = this.byId(id);
    row.status = RewardGrantStatus.COMPLETE;
    return structuredClone(row);
  }
  async findRun() {
    return null;
  }
  async countAchievementTiers() {
    const counts = new Map<string, number>();
    for (const r of this.rows.values()) {
      if (r.kind !== RewardGrantKind.ACHIEVEMENT_TIER) continue;
      const k = `${String(r.meta.achId)}:${String(r.meta.tier)}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return [...counts].map(([k, players]) => {
      const [achId, tier] = k.split(':');
      return { achId, tier: Number(tier), players };
    });
  }
}

/** The ledger: one row per idempotency key, RC × Prosperity Index 1.0. */
function memoryWallet() {
  const ledger = new Map<string, Record<string, unknown>>();
  return {
    ledger,
    grant: jest.fn(async (p: Record<string, unknown>) => {
      const key = p.idempotencyKey as string;
      const replay = ledger.has(key);
      if (!replay) ledger.set(key, p);
      return {
        transactionId: `trx:${key}`,
        asset: p.asset,
        base: p.amount,
        granted: p.amount,
        prosperityIndex: 1,
        idempotentReplay: replay,
      };
    }),
  };
}

const TITLE_ASSET = {
  assetType: AssetType.PLAYER_TITLE,
  assetId: 7019,
  assetName: { en: 'Al-Mutawajid', ar: null },
  description: null,
  rarity: undefined,
};

function setup(
  opts: {
    catalog?: Record<string, typeof TITLE_ASSET>;
    owned?: number[];
  } = {},
) {
  const repo = new MemoryGrantRepo();
  const wallet = memoryWallet();
  const assetData = {
    findActiveByItemCodes: jest.fn(async (codes: string[]) =>
      codes.flatMap((c) => (opts.catalog?.[c] ? [opts.catalog[c]] : [])),
    ),
  };
  const gameDataTrxn = { grantInventoryCredits: jest.fn(async () => {}) };
  const inventory = {
    findByUserIdMongoDoc: jest.fn(async () => ({
      ownTitles: (opts.owned ?? []).map((assetId) => ({ assetId })),
    })),
  };
  const grants = new RewardGrantService(
    repo as never,
    wallet as never,
    assetData as never,
    gameDataTrxn as never,
    inventory as never,
  );
  let achDefs = structuredClone(ACH_DEFS_DEFAULTS);
  const config = {
    get: jest.fn(async (key: string) =>
      key === 'economy'
        ? ECONOMY_DEFAULTS
        : key === 'ach_defs'
          ? achDefs
          : key === 'mission_boards'
            ? MISSION_BOARDS_DEFAULTS
            : undefined,
    ),
  };
  const analytics = { emit: jest.fn() };
  const legacyAchievements = {
    findByTaskKey: jest.fn(async () => null),
  };
  const gameData = { getGameAndAssetFullDoc: jest.fn() };
  const playerRanks = { findCatalogByRank: jest.fn(async () => null) };
  return {
    repo,
    wallet,
    assetData,
    gameDataTrxn,
    inventory,
    grants,
    config,
    analytics,
    setAchDefs: (d: typeof achDefs) => (achDefs = d),
    achievements: new AchievementRewardService(
      config as never,
      grants,
      legacyAchievements as never,
      gameData as never,
      analytics as never,
      assetData as never,
      { countPlayers: jest.fn(async () => 40) } as never,
    ),
    legacyAchievements,
    gameData,
    playerRanks,
    ranks: new RankRewardService(
      config as never,
      grants,
      playerRanks as never,
      gameData as never,
    ),
    missions: new MissionRewardService(
      config as never,
      grants,
      analytics as never,
    ),
  };
}

describe('RewardGrantService (MF5 payouts)', () => {
  const spec = (grantKey: string, itemCode = 'TTL-019') => ({
    userId: USER,
    kind: RewardGrantKind.ACHIEVEMENT_TIER,
    grantKey,
    rc: {
      base: 100,
      source: WalletSource.MILESTONE,
      referenceType: 'achievement_tier',
    },
    item: { itemCode },
  });

  it('pays RC through the ledger and the item through inventory, once per grant key', async () => {
    const t = setup({ catalog: { 'TTL-019': TITLE_ASSET } });
    const first = await t.grants.grant(spec('k1'));
    const again = await t.grants.grant(spec('k1'));

    expect(first.created).toBe(true);
    expect(first.rc).toEqual({
      base: 100,
      granted: 100,
      transactionId: 'trx:k1',
    });
    expect(first.item?.status).toBe(RewardGrantItemStatus.GRANTED);
    expect(again.created).toBe(false);
    expect(again.grantId).toBe(first.grantId);
    expect(t.wallet.grant).toHaveBeenCalledTimes(1);
    expect(t.wallet.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        asset: LedgerAsset.RC,
        amount: 100,
        source: WalletSource.MILESTONE,
        idempotencyKey: 'k1',
      }),
    );
    // Inventory audit id = grant row id: a retry can never credit twice.
    expect(t.gameDataTrxn.grantInventoryCredits).toHaveBeenCalledTimes(1);
    expect(t.gameDataTrxn.grantInventoryCredits).toHaveBeenCalledWith([
      expect.objectContaining({
        _id: first.grantId,
        userId: USER,
        assetId: 7019,
        quantity: 1,
      }),
    ]);
  });

  it('parallel calls with one key write one ledger row', async () => {
    const t = setup({ catalog: { 'TTL-019': TITLE_ASSET } });
    const results = await Promise.all([
      t.grants.grant(spec('k2')),
      t.grants.grant(spec('k2')),
      t.grants.grant(spec('k2')),
    ]);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(t.wallet.ledger.size).toBe(1);
  });

  it('no catalog row yet: recorded as pending_catalog for the M15 backfill, no inventory write', async () => {
    const t = setup();
    const r = await t.grants.grant(spec('k3', 'NFR-013'));
    expect(r.item).toMatchObject({
      itemCode: 'NFR-013',
      status: RewardGrantItemStatus.PENDING_CATALOG,
    });
    expect(t.gameDataTrxn.grantInventoryCredits).not.toHaveBeenCalled();
    // The same item under another key is not recorded twice.
    const other = await t.grants.grant(spec('k4', 'NFR-013'));
    expect(other.item?.status).toBe(RewardGrantItemStatus.ALREADY_OWNED);
  });

  it('an item the player already owns is not granted again (RC still paid)', async () => {
    const t = setup({ catalog: { 'TTL-019': TITLE_ASSET }, owned: [7019] });
    const r = await t.grants.grant(spec('k5'));
    expect(r.item?.status).toBe(RewardGrantItemStatus.ALREADY_OWNED);
    expect(r.rc?.granted).toBe(100);
    expect(t.gameDataTrxn.grantInventoryCredits).not.toHaveBeenCalled();
  });

  it('uses the legacy catalog fallback when the GDD id has no row', async () => {
    const t = setup();
    const fallback = jest.fn(async () => TITLE_ASSET as never);
    const r = await t.grants.grant({
      ...spec('k6', 'TTL-020'),
      item: { itemCode: 'TTL-020', fallback },
    });
    expect(fallback).toHaveBeenCalled();
    expect(r.item).toMatchObject({
      status: RewardGrantItemStatus.GRANTED,
      assetId: 7019,
    });
  });
});

describe('AchievementRewardService (Achievements R1–R3)', () => {
  it('ACH-002 tiers: streaks 2/3/5/7/10', () => {
    const def = ACH_DEFS_DEFAULTS.achievements[1];
    expect(def.task_key).toBe(AchievementTaskKey.WIN_IN_ROW);
    expect(tiersReached(def, 1)).toEqual([]);
    expect(tiersReached(def, 3)).toEqual([1, 2]);
    expect(tiersReached(def, 7)).toEqual([1, 2, 3, 4]);
    expect(tiersReached(def, 10)).toEqual([1, 2, 3, 4, 5]);
  });

  it('a tier = its Player Title + 100 RC (milestone, × Prosperity), once per (player, achievement, tier)', async () => {
    const t = setup({ catalog: { 'TTL-020': TITLE_ASSET } });
    const g = await t.achievements.grantTier(USER, 'ACH-002', 2);
    expect(g).toMatchObject({
      achId: 'ACH-002',
      tier: 2,
      tierName: 'silver',
      titleId: 'TTL-020',
      plate: 'silver',
      grantKey: achievementTierKey(USER, 'ACH-002', 2),
      rc: { base: 100, granted: 100 },
      item: { itemCode: 'TTL-020', status: RewardGrantItemStatus.GRANTED },
    });
    await t.achievements.grantTier(USER, 'ACH-002', 2);
    expect(t.wallet.ledger.size).toBe(1);
    // EV-023 once.
    expect(t.analytics.emit).toHaveBeenCalledTimes(1);
    expect(t.analytics.emit).toHaveBeenCalledWith({
      name: 'achievement_unlock',
      userId: USER,
      params: { ach_id: 'ACH-002', tier: 2, title_id: 'TTL-020' },
    });
  });

  it('Royal tiers use their own animated frame; Bronze–Platinum the shared plates', async () => {
    const t = setup();
    const plates = [];
    for (let tier = 1; tier <= 5; tier++) {
      plates.push(
        (await t.achievements.grantTier(USER, 'ACH-004', tier)).plate,
      );
    }
    expect(plates).toEqual([
      'bronze',
      'silver',
      'gold',
      'amethyst',
      'animated',
    ]);
  });

  it('grantForTotal: ACH-003 total 10 → Bronze, Silver, Gold (1/4/10); a lowered threshold pays at the next call', async () => {
    const t = setup();
    const first = await t.achievements.grantForTotal(USER, 'ACH-003', 10);
    expect(first.map((g) => g.titleId)).toEqual([
      'TTL-024',
      'TTL-025',
      'TTL-026',
    ]);
    const lowered = structuredClone(ACH_DEFS_DEFAULTS);
    lowered.achievements[2].thresholds = [1, 4, 10, 12, 80];
    t.setAchDefs(lowered);
    const next = await t.achievements.grantForTotal(USER, 'ACH-003', 12);
    expect(next.filter((g) => g.created).map((g) => g.tier)).toEqual([4]);
    expect(t.wallet.ledger.size).toBe(4);
  });

  it('ADM-46 stats: players per tier as a share of player accounts; titles missing from the catalog', async () => {
    const t = setup({
      catalog: {
        'TTL-019': {
          ...TITLE_ASSET,
          metaData: { itemCode: 'TTL-019' },
        } as never,
      },
    });
    await t.achievements.grantForTotal(USER, 'ACH-002', 3);
    const stats = await t.achievements.adminStats();
    expect(stats.players).toBe(40);
    expect(stats.tier_rc).toBe(100);
    const ach2 = stats.achievements.find((a) => a.id === 'ACH-002')!;
    expect(
      ach2.tiers.map((x) => [x.threshold, x.title_id, x.players, x.pct]),
    ).toEqual([
      [2, 'TTL-019', 1, 2.5],
      [3, 'TTL-020', 1, 2.5],
      [5, 'TTL-021', 0, 0],
      [7, 'TTL-022', 0, 0],
      [10, 'TTL-023', 0, 0],
    ]);
    expect(stats.missing_titles).toHaveLength(34);
    expect(stats.missing_titles).not.toContain('TTL-019');
  });

  it('refuses an unknown achievement or tier', async () => {
    const t = setup();
    await expect(t.achievements.grantTier(USER, 'ACH-099', 1)).rejects.toThrow(
      /Unknown achievement/,
    );
    await expect(t.achievements.grantTier(USER, 'ACH-001', 6)).rejects.toThrow(
      /Tier must be/,
    );
  });
});

describe('RankRewardService (Rank Rewards R1–R4)', () => {
  it('200 RC on every full-rank promotion, every season: a re-climb after the soft reset pays again', async () => {
    const t = setup();
    const s1 = await t.ranks.grantPromotionRc(USER, 1, PlayerRankNo.FURSAN);
    const s1again = await t.ranks.grantPromotionRc(
      USER,
      1,
      PlayerRankNo.FURSAN,
    );
    const s2 = await t.ranks.grantPromotionRc(USER, 2, PlayerRankNo.FURSAN);
    expect(s1.rc?.base).toBe(200);
    expect(s1.grantKey).toBe(rankPromotionKey(USER, 1, PlayerRankNo.FURSAN));
    expect(s1again.created).toBe(false);
    expect(s2.created).toBe(true);
    expect(t.wallet.ledger.size).toBe(2);
    expect([...t.wallet.ledger.values()][0]).toMatchObject({
      source: WalletSource.MILESTONE,
      referenceType: 'rank_promotion',
    });
  });

  it('the rank-up item is granted on the first promotion ever only (no season in its key)', async () => {
    const t = setup();
    const first = await t.ranks.onFullRankPromotion(USER, 1, PlayerRankNo.SAQR);
    const reclimb = await t.ranks.onFullRankPromotion(
      USER,
      2,
      PlayerRankNo.SAQR,
    );
    expect(first.item).toMatchObject({
      created: true,
      grantKey: rankItemKey(USER, PlayerRankNo.SAQR),
      item: { itemCode: 'NFR-013' },
    });
    expect(reclimb.item.created).toBe(false);
    expect(reclimb.rc.created).toBe(true);
    // Promotion RC twice (2 seasons), the item once; no RC on the item path.
    expect(t.wallet.ledger.size).toBe(2);
  });

  it('rank-up items per GDD: Saqr NFR-013 · Fursan PDC-010 · Ameer DEC-041 (Decal on the car) · Malik PFR-017 · Sultan X TTL-013', async () => {
    const t = setup();
    const codes = [];
    for (const rank of [
      PlayerRankNo.SAQR,
      PlayerRankNo.FURSAN,
      PlayerRankNo.AMEER,
      PlayerRankNo.MALIK,
      PlayerRankNo.SULTAN_X,
    ]) {
      codes.push((await t.ranks.grantRankUpItem(USER, rank)).item?.itemCode);
    }
    expect(codes).toEqual([
      'NFR-013',
      'PDC-010',
      'DEC-041',
      'PFR-017',
      'TTL-013',
    ]);
    await expect(
      t.ranks.grantRankUpItem(USER, PlayerRankNo.SALIK),
    ).rejects.toThrow(/not a full-rank promotion/);
  });

  it('season trail: tint of the highest rank reached, Salik none, once per (player, season)', async () => {
    const t = setup();
    const season = {
      season_id: 1,
      trails: {
        saqr: 'TRL-101',
        fursan: 'TRL-102',
        ameer: 'TRL-103',
        malik: 'TRL-104',
        sultan_x: 'TRL-105',
      },
    };
    expect(trailTintFor(PlayerRankNo.SALIK)).toBeNull();
    expect(
      await t.ranks.grantSeasonTrail(USER, season, PlayerRankNo.SALIK),
    ).toBeNull();
    const ameer = await t.ranks.grantSeasonTrail(
      USER,
      season,
      PlayerRankNo.AMEER,
    );
    expect(ameer?.item?.itemCode).toBe('TRL-103');
    expect(ameer?.rc).toBeNull();
    const again = await t.ranks.grantSeasonTrail(
      USER,
      season,
      PlayerRankNo.SULTAN_X,
    );
    expect(again?.created).toBe(false);
    expect(again?.item?.itemCode).toBe('TRL-103');
    expect(t.wallet.grant).not.toHaveBeenCalled();
  });
});

describe('MissionRewardService (Mission Machine R14)', () => {
  it('daily Hard = 35 RC, weekly Medium = 55 RC (source mission), once per mission window; EV-010 once', async () => {
    const t = setup();
    const daily = await t.missions.grantMissionRc(USER, {
      seasonId: 1,
      missionId: 'D06-S1',
      type: MissionType.DAILY,
      difficulty: MissionDifficulty.HARD,
      windowKey: '2026-12-06',
    });
    const weekly = await t.missions.grantMissionRc(USER, {
      seasonId: 1,
      missionId: 'W1-M1',
      type: MissionType.WEEKLY,
      difficulty: MissionDifficulty.MEDIUM,
      windowKey: '2026-W49',
    });
    await t.missions.grantMissionRc(USER, {
      seasonId: 1,
      missionId: 'W1-M1',
      type: MissionType.WEEKLY,
      difficulty: MissionDifficulty.MEDIUM,
      windowKey: '2026-W49',
    });
    expect(daily.rc?.base).toBe(35);
    expect(weekly.rc?.base).toBe(55);
    expect(t.wallet.ledger.size).toBe(2);
    expect([...t.wallet.ledger.values()][1]).toMatchObject({
      source: WalletSource.MISSION,
    });
    expect(t.analytics.emit).toHaveBeenCalledTimes(2);
    expect(t.analytics.emit).toHaveBeenLastCalledWith({
      name: 'mission_event',
      userId: USER,
      params: {
        action: 'completed',
        mission_id: 'W1-M1',
        cadence: 'weekly',
        difficulty: 'm',
        rc: 55,
      },
    });
  });

  it('board missions: BP1 W1-M5 (Hard weekly) = 80 RC, D03-S1 (Medium daily) = 20 RC; unknown id refused', async () => {
    const t = setup();
    const w = await t.missions.grantBoardMission(USER, {
      passId: 'BP1',
      missionId: 'W1-M5',
      windowKey: '2027-W01',
    });
    const d = await t.missions.grantBoardMission(USER, {
      passId: 'BP1',
      missionId: 'D03-S1',
      windowKey: '2027-01-03',
    });
    expect([w.rc?.base, d.rc?.base]).toEqual([80, 20]);
    expect(w.grantKey).toBe(`mission_rc:${USER}:BP1:W1-M5:2027-W01`);
    await expect(
      t.missions.grantBoardMission(USER, {
        passId: 'BP9',
        missionId: 'W1-M5',
        windowKey: '2027-W01',
      }),
    ).rejects.toThrow(/Unknown mission/);
  });
});

describe('MissionRewardService.grantClaimedMission (BF16, Maulik §83 #2)', () => {
  /** Prosperity 1.05 per Income line, rounded down (Tycoon #13). */
  function prosperity(t: ReturnType<typeof setup>) {
    t.wallet.grant.mockImplementation(async (p: Record<string, unknown>) => {
      const key = p.idempotencyKey as string;
      const replay = t.wallet.ledger.has(key);
      if (!replay) t.wallet.ledger.set(key, p);
      const lines = (p.lines as number[] | undefined) ?? [p.amount as number];
      const paid = lines.map((l) => Math.floor(l * 1.05));
      return {
        transactionId: `trx:${key}`,
        asset: p.asset,
        base: p.amount,
        granted: replay ? 0 : paid.reduce((s, l) => s + l, 0),
        prosperityIndex: 1.05,
        idempotentReplay: replay,
        linesGranted: paid,
      };
    });
  }
  const claim = (
    type: MissionType,
    difficulty: MissionDifficulty,
    missionId = 7,
  ) => ({
    seasonId: 3,
    missionId,
    type,
    difficulty,
    completedAt: new Date('2027-01-15T22:30:00Z'),
  });

  it('pays the table value per cadence and difficulty, as one Income line', async () => {
    const t = setup();
    const T = ECONOMY_DEFAULTS.mission_rc_table;
    const cases: [MissionType, MissionDifficulty, number][] = [
      [MissionType.DAILY, MissionDifficulty.EASY, T.daily.easy],
      [MissionType.DAILY, MissionDifficulty.MEDIUM, T.daily.medium],
      [MissionType.DAILY, MissionDifficulty.HARD, T.daily.hard],
      [MissionType.WEEKLY, MissionDifficulty.EASY, T.weekly.easy],
      [MissionType.WEEKLY, MissionDifficulty.MEDIUM, T.weekly.medium],
      [MissionType.WEEKLY, MissionDifficulty.HARD, T.weekly.hard],
    ];
    let id = 1;
    for (const [type, diff, rc] of cases) {
      const r = await t.missions.grantClaimedMission(
        USER,
        claim(type, diff, id++),
      );
      expect(r.rc?.base).toBe(rc);
      const call = t.wallet.grant.mock.calls.at(-1)![0];
      expect(call).toMatchObject({
        asset: LedgerAsset.RC,
        amount: rc,
        lines: [rc],
        source: WalletSource.MISSION,
      });
    }
    expect([T.daily.easy, T.daily.medium, T.daily.hard]).toEqual([15, 20, 35]);
    expect([T.weekly.easy, T.weekly.medium, T.weekly.hard]).toEqual([
      35, 55, 80,
    ]);
  });

  it('Prosperity 1.05: floor per line (daily hard 35 → 36, weekly medium 55 → 57)', async () => {
    const t = setup();
    prosperity(t);
    const a = await t.missions.grantClaimedMission(
      USER,
      claim(MissionType.DAILY, MissionDifficulty.HARD, 1),
    );
    const b = await t.missions.grantClaimedMission(
      USER,
      claim(MissionType.WEEKLY, MissionDifficulty.MEDIUM, 2),
    );
    expect(a.rc?.granted).toBe(36);
    expect(b.rc?.granted).toBe(57);
  });

  it('one payout per Captain, season and mission: a second claim pays nothing', async () => {
    const t = setup();
    const first = await t.missions.grantClaimedMission(
      USER,
      claim(MissionType.DAILY, MissionDifficulty.MEDIUM),
    );
    const again = await t.missions.grantClaimedMission(USER, {
      ...claim(MissionType.DAILY, MissionDifficulty.MEDIUM),
      completedAt: new Date('2027-01-20T10:00:00Z'),
    });
    expect(first.grantKey).toBe(missionClaimRcKey(USER, 3, 7));
    expect(first.created).toBe(true);
    expect(again.created).toBe(false);
    expect(again.grantId).toBe(first.grantId);
    expect(t.wallet.ledger.size).toBe(1);
  });

  it('EX-007 arm B pays 25 for a medium daily, read for the Riyadh completion day', async () => {
    const t = setup();
    const hooks = {
      missionTable: jest.fn(
        async (_u: string, _d: Date, table: MissionRcTable) => ({
          table: { ...table, daily: { easy: 15, medium: 25, hard: 35 } },
          arm: { variant: 'B', value: table.daily },
        }),
      ),
    };
    Object.assign(t.missions, { abHooks: hooks });
    const r = await t.missions.grantClaimedMission(
      USER,
      claim(MissionType.DAILY, MissionDifficulty.MEDIUM),
    );
    expect(r.rc?.base).toBe(25);
    // 15 Jan 22:30Z = 16 Jan 01:30 Riyadh → the 16 Jan mission day.
    expect(hooks.missionTable.mock.calls[0][1]).toEqual(
      new Date('2027-01-15T21:00:00Z'),
    );
    expect(riyadhDayKey(new Date('2027-01-15T22:30:00Z'))).toBe('2027-01-16');
  });
});
