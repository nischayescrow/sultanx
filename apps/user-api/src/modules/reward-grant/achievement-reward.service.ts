import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { RemoteConfigService } from '../config/config.service';
import {
  ACH_TIER_NAMES,
  ACH_TIER_PLATES,
  type AchDef,
  type AchDefsConfig,
} from '../config/keys/ach-defs.schema';
import { WalletSource } from '../wallet/types/wallet.type';
import { AchievementService } from '../achievement/achievement.service';
import { GameDataService } from '../gameData/gameData.service';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { AssetDataService } from '../assetData/assetData.service';
import { UserService } from '../user/user.service';
import {
  RewardGrantService,
  type RewardGrantResult,
} from './reward-grant.service';
import { RewardGrantKind } from './schemas/reward-grant.schema';

/** Idempotency key of one achievement tier: once per (player, achievement, tier). */
export function achievementTierKey(
  userId: string,
  achId: string,
  tier: number,
): string {
  return `ach_tier:${userId}:${achId}:${tier}`;
}

/** Tiers (1 = Bronze … 5 = Royal) whose threshold a lifetime total has reached. */
export function tiersReached(def: Pick<AchDef, 'thresholds'>, value: number) {
  return def.thresholds
    .map((threshold, i) => ({ tier: i + 1, threshold }))
    .filter((t) => value >= t.threshold)
    .map((t) => t.tier);
}

/** Title frame of a tier: shared plates Bronze–Platinum, animated for Royal (R1). */
export function achievementPlate(tier: number) {
  return ACH_TIER_PLATES[tier - 1];
}

export type AchievementAdminStats = {
  /** Player accounts (staff excluded). */
  players: number;
  tier_rc: number;
  achievements: {
    id: string;
    tiers: {
      tier: number;
      threshold: number;
      title_id: string;
      players: number;
      /** Share of player accounts, one decimal. */
      pct: number;
    }[];
  }[];
  /** Title ids with no Item catalog row (`metaData.itemCode`) yet. */
  missing_titles: string[];
};

export type AchievementTierGrant = RewardGrantResult & {
  achId: string;
  tier: number;
  tierName: (typeof ACH_TIER_NAMES)[number];
  titleId: string;
  plate: (typeof ACH_TIER_PLATES)[number];
};

/**
 * Achievement tier rewards (Achievements R1–R3, MF5): each tier grants its
 * Player Title + `economy.ach_tier_rc` RC (milestone RC, × Prosperity Index),
 * once per (player, achievement, tier). Progress counting stays with the
 * match settle (G01/G06, paused); it calls `grantForTotal` with the lifetime
 * total in the counting scope of `ach_defs.counting_scope`.
 */
@Injectable()
export class AchievementRewardService {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly grants: RewardGrantService,
    private readonly achievements: AchievementService,
    private readonly gameData: GameDataService,
    private readonly analytics: ServerAnalyticsService,
    private readonly assetData: AssetDataService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
  ) {}

  async defs(): Promise<AchDefsConfig> {
    return this.config.get('ach_defs');
  }

  /** Grants one tier (1 = Bronze … 5 = Royal). A repeat returns the first grant. */
  async grantTier(
    userId: string,
    achId: string,
    tier: number,
    ctx: { matchId?: string | null } = {},
  ): Promise<AchievementTierGrant> {
    const [defs, economy] = await Promise.all([
      this.defs(),
      this.config.get('economy'),
    ]);
    const def = defs.achievements.find((a) => a.id === achId);
    if (!def) {
      throw new BadRequestException(`Unknown achievement ${achId}`);
    }
    if (!Number.isInteger(tier) || tier < 1 || tier > def.titles.length) {
      throw new BadRequestException(`Tier must be 1–${def.titles.length}`);
    }
    const titleId = def.titles[tier - 1];

    const result = await this.grants.grant({
      userId,
      kind: RewardGrantKind.ACHIEVEMENT_TIER,
      grantKey: achievementTierKey(userId, achId, tier),
      rc: {
        base: economy.ach_tier_rc,
        source: WalletSource.MILESTONE,
        referenceType: 'achievement_tier',
      },
      item: {
        itemCode: titleId,
        fallback: () => this.legacyTitle(def, tier),
      },
      meta: {
        achId,
        tier,
        threshold: def.thresholds[tier - 1],
        matchId: ctx.matchId ?? null,
      },
    });

    if (result.created) {
      this.analytics.emit({
        name: 'achievement_unlock',
        userId,
        params: { ach_id: achId, tier, title_id: titleId },
      });
    }

    return {
      ...result,
      achId,
      tier,
      tierName: ACH_TIER_NAMES[tier - 1],
      titleId,
      plate: achievementPlate(tier),
    };
  }

  /**
   * Grants every tier a lifetime total has reached and not yet been paid.
   * Lowering a threshold therefore grants players already past it on their
   * next call (ADM-46 checks); tiers already earned stay earned.
   */
  async grantForTotal(
    userId: string,
    achId: string,
    lifetimeTotal: number,
    ctx: { matchId?: string | null } = {},
  ): Promise<AchievementTierGrant[]> {
    const def = (await this.defs()).achievements.find((a) => a.id === achId);
    if (!def) {
      throw new BadRequestException(`Unknown achievement ${achId}`);
    }
    const out: AchievementTierGrant[] = [];
    for (const tier of tiersReached(def, lifetimeTotal)) {
      out.push(await this.grantTier(userId, achId, tier, ctx));
    }
    return out;
  }

  /**
   * ADM-46 live panel + checks: players who reached each tier (all-time,
   * from the tier grants) as a share of player accounts, the tier RC, and the
   * title ids that have no catalog row yet (Item catalog check).
   */
  async adminStats(): Promise<AchievementAdminStats> {
    const [defs, economy, players, counts] = await Promise.all([
      this.defs(),
      this.config.get('economy'),
      this.users.countPlayers(),
      this.grants.countAchievementTiers(),
    ]);
    const titles = defs.achievements.flatMap((a) => a.titles);
    const inCatalog = new Set(
      (await this.assetData.findActiveByItemCodes(titles))
        .map((row) => row.metaData?.itemCode)
        .filter((code): code is string => !!code),
    );
    const reached = new Map(
      counts.map((c) => [`${c.achId}:${c.tier}`, c.players]),
    );
    return {
      players,
      tier_rc: economy.ach_tier_rc,
      achievements: defs.achievements.map((a) => ({
        id: a.id,
        tiers: a.thresholds.map((threshold, i) => {
          const count = reached.get(`${a.id}:${i + 1}`) ?? 0;
          return {
            tier: i + 1,
            threshold,
            title_id: a.titles[i],
            players: count,
            pct: players > 0 ? Math.round((count / players) * 1000) / 10 : 0,
          };
        }),
      })),
      missing_titles: titles.filter((t) => !inCatalog.has(t)),
    };
  }

  /**
   * The shipped client's legacy achievement catalog (one reward per tier),
   * used until the GDD title id exists in the catalog (M15).
   */
  private async legacyTitle(def: AchDef, tier: number) {
    const family = await this.achievements.findByTaskKey(def.task_key);
    const rewardId = family?.tiers.find((t) => t.tier === tier)?.rewardId;
    if (!rewardId) return null;
    try {
      const full = await this.gameData.getGameAndAssetFullDoc(String(rewardId));
      return full?.assetData ?? null;
    } catch {
      return null;
    }
  }
}
