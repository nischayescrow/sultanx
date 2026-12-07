import { BadRequestException, Injectable } from '@nestjs/common';
import { RemoteConfigService } from '../config/config.service';
import {
  LEVEL_CONSUMABLE_CATEGORIES,
  type LevelRewardRow,
} from '../config/keys/level-rewards.schema';
import { LEVEL_CAP } from '../playerlevel/level-curve';
import { WalletSource } from '../wallet/types/wallet.type';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import {
  RewardGrantService,
  type RewardGrantResult,
} from './reward-grant.service';
import { RewardGrantKind } from './schemas/reward-grant.schema';

/** Idempotency key of one level-up: once per (player, level), forever. */
export function levelUpKey(userId: string, level: number): string {
  return `level_up:${userId}:${level}`;
}

export type LevelUpGrant = RewardGrantResult & {
  level: number;
  reward: LevelRewardRow;
};

/**
 * Player Level-up payout (GDD Level Rewards R9, Currency #1; M08): every
 * level-up L2–L50 pays `economy.level_up_rc` RC (milestone RC, × Prosperity
 * Index) and the level's item from `level_rewards`, once per player and
 * level. A placeholder item stays `pending_catalog` until the catalog has it.
 */
@Injectable()
export class LevelRewardService {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly grants: RewardGrantService,
    private readonly analytics: ServerAnalyticsService,
  ) {}

  async table(): Promise<LevelRewardRow[]> {
    return (await this.config.get('level_rewards')).levels;
  }

  /**
   * L1 (the start level) has no level-up RC; its item (a Decal since GDD
   * 2026-11-16) is granted once with the starter loadout at account creation
   * (M15). Same key scheme as level-ups, so it is paid once per player.
   */
  async grantStartLevel(userId: string): Promise<RewardGrantResult | null> {
    const reward = (await this.table()).find((row) => row.level === 1);
    if (!reward?.item_id) return null;
    return this.grants.grant({
      userId,
      kind: RewardGrantKind.LEVEL_UP,
      grantKey: levelUpKey(userId, 1),
      rc: null,
      item: {
        itemCode: reward.item_id,
        consumable: LEVEL_CONSUMABLE_CATEGORIES.has(reward.category),
      },
      meta: {
        level: 1,
        category: reward.category,
        rarity: reward.rarity,
        placeholder: reward.placeholder,
        starter: true,
      },
    });
  }

  /** Pays reaching `level`. A repeat returns the first grant. */
  async grantLevel(
    userId: string,
    level: number,
    ctx: { lxpTotal?: number } = {},
  ): Promise<LevelUpGrant> {
    if (!Number.isInteger(level) || level < 2 || level > LEVEL_CAP) {
      throw new BadRequestException(`Level-up must be to L2–L${LEVEL_CAP}`);
    }
    const [table, economy] = await Promise.all([
      this.table(),
      this.config.get('economy'),
    ]);
    const reward = table.find((row) => row.level === level);
    if (!reward) {
      throw new BadRequestException(`No level_rewards row for L${level}`);
    }

    const result = await this.grants.grant({
      userId,
      kind: RewardGrantKind.LEVEL_UP,
      grantKey: levelUpKey(userId, level),
      rc: {
        base: economy.level_up_rc,
        source: WalletSource.MILESTONE,
        referenceType: 'level_up',
      },
      item: {
        itemCode: reward.item_id,
        consumable: LEVEL_CONSUMABLE_CATEGORIES.has(reward.category),
      },
      meta: {
        level,
        category: reward.category,
        rarity: reward.rarity,
        placeholder: reward.placeholder,
      },
    });

    if (result.created) {
      this.analytics.emit({
        name: 'level_up',
        userId,
        params: { level, lxp_total: ctx.lxpTotal ?? 0 },
      });
    }

    return { ...result, level, reward };
  }
}
