import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import type { MongoEntity } from '@/types/common.type';
import { ClockService } from '../clock/clock.service';
import { RemoteConfigService } from '../config/config.service';
import type { DailyRotationItem } from '../config/keys/daily-reward.schema';
import { WalletService } from '../wallet/wallet.service';
import { LedgerAsset, WalletSource } from '../wallet/types/wallet.type';
import { LxpBoostService } from '../lxp-boost/lxp-boost.service';
import { LxpBoostSource } from '../lxp-boost/types/lxp-boost.types';
import { AssetDataService, assetRefKey } from '../assetData/assetData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { GameDataTrxnType } from '../game-data-transaction/schemas/game-data-transaction.schema';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { LocalizationService } from '../localization/localization.service';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { RewardProgressService } from './reward-progress.service';
import {
  DailyClaimRepository,
  type DailyClaimResults,
} from './repository/daily-claim.repository';
import {
  DailyClaim,
  DailyClaimItemStatus,
  DailyClaimStatus,
} from './schemas/daily-claim.schema';
import {
  addDays,
  CALENDAR_DAYS,
  calendarDayOf,
  type CalendarDay,
  dayStateOf,
  hasReward,
  rewardFor,
  rotationWeekFor,
  weekKeyOfRotation,
} from './calendar/daily-calendar';
import type {
  DailyCalendarView,
  DailyClaimView,
  DailyItemView,
} from './types/daily-calendar.types';

type ClaimRow = MongoEntity<DailyClaim>;

export const DAILY_REWARD_LOCKED = 'DAILY_REWARD_LOCKED';

/** Ledger idempotency key of a day's RC grant (T27). */
export function dailyBonusKey(userId: string, dayKey: string): string {
  return `daily_bonus:${userId}:${dayKey}`;
}

/** Source ref of a day's LXP boost. */
export function dailyBoostRef(userId: string, dayKey: string): string {
  return `daily_reward:${userId}:${dayKey}`;
}

/**
 * Daily Reward weekly calendar (Daily_Reward GDD, P5.7, T27).
 *
 * - The day is the Asia/Riyadh weekday (Mon = 1). Only today can be claimed;
 *   a missed day is lost (DR R1, H-#2).
 * - RC goes through the ledger (source DAILY_BONUS, × Prosperity); LXP boosts
 *   start on claim; cosmetics follow the rotation data (`daily_reward` key).
 * - One claim per player per day: the request that completes the row gets
 *   200; a repeat (or a parallel request) gets 400 DAILY_REWARD_LOCKED. A
 *   retry of an unfinished (pending) row finishes it.
 * - A rotation item earned on an earlier loop is not granted again
 *   (`already_owned`, M04).
 */
@Injectable()
export class DailyCalendarService {
  private readonly logger = new Logger(DailyCalendarService.name);

  constructor(
    private readonly claims: DailyClaimRepository,
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    private readonly wallet: WalletService,
    private readonly boosts: LxpBoostService,
    private readonly assetData: AssetDataService,
    private readonly gameDataTrxn: GameDataTrxnService,
    private readonly rewardProgress: RewardProgressService,
    private readonly localization: LocalizationService,
    private readonly analytics: ServerAnalyticsService,
  ) {}

  /** Claims today's reward; a repeat the same day is 400 DAILY_REWARD_LOCKED. */
  async claim(userId: string, lang: Language): Promise<DailyClaimView> {
    const at = this.clock.now();
    const dayKey = this.clock.dayKey(at);
    const weekKey = this.clock.weekKey(at);

    let row = await this.claims.findByUserDay(userId, dayKey);
    if (row?.status === DailyClaimStatus.COMPLETE) {
      throw this.alreadyClaimed(lang);
    }

    if (!row) {
      const config = await this.config.get('daily_reward');
      const day = calendarDayOf(dayKey, weekKey);
      const rotationWeek = rotationWeekFor(
        weekKey,
        config.rotation_anchor,
        config.rotation.length,
      );
      const reward = rewardFor(config, day, rotationWeek);
      if (!hasReward(reward)) {
        throw new BadRequestException({
          statusCode: 400,
          code: DAILY_REWARD_LOCKED,
          message: this.localization.translateByI18(
            'common.DailyRewardLocked',
            lang,
          ),
        });
      }

      const firstClaim = !(await this.claims.existsForUser(userId));
      const owned =
        reward.item !== null &&
        (await this.claims.hasEarnedItem(userId, reward.item.item_id));
      ({ row } = await this.claims.insertPending({
        userId,
        dayKey,
        weekKey,
        day,
        rotationWeek: reward.rotating ? rotationWeek : null,
        firstClaim,
        claimedAt: at,
        rc:
          reward.rc > 0
            ? {
                base: reward.rc,
                granted: null,
                prosperityIndex: null,
                transactionId: null,
              }
            : null,
        lxpBoost: reward.lxp_boost
          ? {
              multiplier: reward.lxp_boost.multiplier,
              durationS: reward.lxp_boost.duration_s,
              boostId: null,
              startsAt: null,
              endsAt: null,
            }
          : null,
        item: reward.item
          ? this.plannedItem(reward.item, reward.exclusive, owned)
          : null,
      }));
      if (row.status === DailyClaimStatus.COMPLETE) {
        throw this.alreadyClaimed(lang);
      }
    }

    // Every step is idempotent, so a parallel or retried request may run them too.
    const results = await this.fulfil(userId, row);
    const completed = await this.claims.complete(row._id, results);
    if (!completed) throw this.alreadyClaimed(lang); // a parallel request won
    await this.afterClaim(userId, completed);
    return this.toClaimView(completed, lang);
  }

  private alreadyClaimed(lang: Language): BadRequestException {
    return new BadRequestException({
      statusCode: 400,
      code: DAILY_REWARD_LOCKED,
      message: this.localization.translateByI18(
        'common.DailyRewardAlreadyClaimed',
        lang,
      ),
    });
  }

  /**
   * LOB-03 calendar for this player. `week` = selector value (rotation week
   * of the current 8-week loop); omitted = the current calendar week.
   */
  async calendar(
    userId: string,
    lang: Language,
    week?: number,
  ): Promise<DailyCalendarView> {
    const at = this.clock.now();
    const todayKey = this.clock.dayKey(at);
    const currentWeekKey = this.clock.weekKey(at);
    const config = await this.config.get('daily_reward');
    const anchor = config.rotation_anchor;
    const weeks = config.rotation.length;
    const currentRotation = rotationWeekFor(currentWeekKey, anchor, weeks);

    if (week !== undefined && week > Math.max(weeks, 1)) {
      throw new BadRequestException(
        `week must be between 1 and ${Math.max(weeks, 1)}`,
      );
    }

    let weekKey: string | null = currentWeekKey;
    let rotationWeek = currentRotation;
    if (week !== undefined) {
      rotationWeek = week;
      // The selected week of the current loop (DR R12): earlier weeks show
      // CLAIMED / MISSED, later ones LOCKED.
      weekKey = anchor
        ? weekKeyOfRotation(anchor, week, currentWeekKey, weeks)
        : null;
    }

    const [rows, firstClaimDone, activeBoost] = await Promise.all([
      weekKey
        ? this.claims.findInRange(userId, weekKey, addDays(weekKey, 6))
        : Promise.resolve([] as ClaimRow[]),
      this.claims.existsForUser(userId),
      this.boosts.active(userId, at),
    ]);
    const byDay = new Map(rows.map((r) => [r.dayKey, r]));

    const days = CALENDAR_DAYS.map((day) => {
      const reward = rewardFor(config, day, rotationWeek);
      const dayKey = weekKey ? addDays(weekKey, day - 1) : null;
      const claim = dayKey ? byDay.get(dayKey) : undefined;
      return {
        day,
        day_key: dayKey,
        state: dayKey
          ? dayStateOf({
              dayKey,
              todayKey,
              claimed: claim !== undefined,
              hasReward: hasReward(reward),
            })
          : ('LOCKED' as const),
        rc: reward.rc > 0 ? reward.rc : null,
        lxp_boost: reward.lxp_boost
          ? {
              multiplier: reward.lxp_boost.multiplier,
              duration_s: reward.lxp_boost.duration_s,
            }
          : null,
        item: reward.item
          ? this.itemView(reward.item, reward.exclusive, lang)
          : null,
        claim_id: claim ? String(claim._id) : null,
      };
    });

    return {
      server_time: at.toISOString(),
      today_key: todayKey,
      today: calendarDayOf(todayKey, currentWeekKey),
      reset_at: this.clock.startOfNextDay(at).toISOString(),
      rotation_week: currentRotation,
      selected_week: week ?? null,
      weeks_available: weeks,
      preview: weekKey === null,
      first_claim_done: firstClaimDone,
      active_lxp_boost: activeBoost,
      days,
    };
  }

  private plannedItem(
    item: DailyRotationItem,
    exclusive: boolean,
    owned: boolean,
  ): NonNullable<DailyClaim['item']> {
    return {
      itemId: item.item_id,
      nameEn: item.name.en,
      nameAr: item.name.ar,
      exclusive,
      assetType: item.asset_ref?.asset_type ?? null,
      assetId: item.asset_ref?.asset_id ?? null,
      status: owned
        ? DailyClaimItemStatus.ALREADY_OWNED
        : DailyClaimItemStatus.PENDING,
    };
  }

  /** Runs the planned grants. Each is idempotent per (user, day). */
  private async fulfil(
    userId: string,
    row: ClaimRow,
  ): Promise<DailyClaimResults> {
    let rc = row.rc;
    if (rc && rc.base > 0) {
      const grant = await this.wallet.grant({
        userId,
        asset: LedgerAsset.RC,
        amount: rc.base,
        source: WalletSource.DAILY_BONUS,
        idempotencyKey: dailyBonusKey(userId, row.dayKey),
        referenceType: 'daily_reward_claim',
        referenceId: String(row._id),
        meta: { day: row.day, dayKey: row.dayKey },
      });
      rc = {
        base: rc.base,
        granted: grant.granted,
        prosperityIndex: grant.prosperityIndex,
        transactionId: grant.transactionId,
      };
    }

    let lxpBoost = row.lxpBoost;
    if (lxpBoost) {
      const boost = await this.boosts.grant({
        userId,
        source: LxpBoostSource.DAILY_REWARD,
        sourceRef: dailyBoostRef(userId, row.dayKey),
        multiplier: lxpBoost.multiplier,
        durationS: lxpBoost.durationS,
        startsAt: new Date(row.claimedAt),
      });
      lxpBoost = {
        ...lxpBoost,
        boostId: boost.id,
        startsAt: new Date(boost.starts_at),
        endsAt: new Date(boost.ends_at),
      };
    }

    let item = row.item;
    if (item && item.status === DailyClaimItemStatus.PENDING) {
      item = { ...item, status: await this.grantItem(userId, row, item) };
    }

    return { rc, lxpBoost, item };
  }

  /**
   * Grants the cosmetic through inventory when the rotation entry maps to a
   * legacy catalog row; otherwise records it for the P6.1 backfill.
   */
  private async grantItem(
    userId: string,
    row: ClaimRow,
    item: NonNullable<DailyClaim['item']>,
  ): Promise<DailyClaimItemStatus> {
    if (item.assetType === null || item.assetId === null) {
      return DailyClaimItemStatus.PENDING_CATALOG;
    }
    const docs = await this.assetData.fetchFullDocs([
      { assetType: item.assetType, assetId: item.assetId },
    ]);
    const asset = docs.get(assetRefKey(item.assetType, item.assetId));
    if (!asset) {
      this.logger.warn(
        `Daily reward ${item.itemId}: asset ${item.assetType}:${item.assetId} not in catalog; left for backfill`,
      );
      return DailyClaimItemStatus.PENDING_CATALOG;
    }
    // The claim id is the audit row id, so a retry never grants twice.
    await this.gameDataTrxn.grantInventoryCredits([
      {
        _id: String(row._id),
        userId,
        source: GameDataSource.REWARD_SYSTEM,
        assetName: asset.assetName,
        assetType: asset.assetType,
        assetId: asset.assetId,
        assetDescription: asset.description ?? undefined,
        rarity: asset.rarity,
        quantity: 1,
        transactionType: GameDataTrxnType.CREDIT,
        isConsumable: false,
        isTradable: false,
      },
    ]);
    return DailyClaimItemStatus.GRANTED;
  }

  /** Once per claim: EV-011 and the legacy bit-mask for the shipped client. */
  private async afterClaim(userId: string, row: ClaimRow): Promise<void> {
    const rcGranted = row.rc?.granted ?? 0;
    this.analytics.emit({
      name: 'daily_bonus_claim',
      userId,
      params: {
        day_index: row.day,
        reward_type: row.item ? 'cosmetic' : row.rc ? 'rc' : 'lxp_boost',
        rc: rcGranted,
      },
    });
    await this.markLegacyProgress(userId, new Date(row.claimedAt));
  }

  /**
   * The shipped client reads `GET /reward/daily-reward` (P5.7.5 legacy):
   * set its claimed bit for the legacy `currentDay`, best effort.
   */
  private async markLegacyProgress(userId: string, at: Date): Promise<void> {
    try {
      const { data } = await this.rewardProgress.findByUserId(userId);
      await this.rewardProgress.tryReserveClaim(String(data._id), {
        isBumper: false,
        day: data.currentDay,
        claimedAt: at,
      });
    } catch (err) {
      this.logger.debug(
        `Legacy daily progress not updated for ${userId}: ${String(err)}`,
      );
    }
  }

  private itemView(
    item: DailyRotationItem,
    exclusive: boolean,
    lang: Language,
  ): DailyItemView {
    return {
      item_id: item.item_id,
      name:
        lang === Language.ARABIC && item.name.ar ? item.name.ar : item.name.en,
      exclusive,
      asset_type: item.asset_ref?.asset_type ?? null,
      asset_id: item.asset_ref?.asset_id ?? null,
    };
  }

  private toClaimView(row: ClaimRow, lang: Language): DailyClaimView {
    const item = row.item;
    return {
      claim_id: String(row._id),
      day_key: row.dayKey,
      day: row.day as CalendarDay,
      rotation_week: row.rotationWeek ?? null,
      claimed_at: new Date(row.claimedAt).toISOString(),
      first_claim: row.firstClaim,
      idempotent_replay: false,
      rc: row.rc
        ? {
            base: row.rc.base,
            granted: row.rc.granted ?? 0,
            prosperity_index: row.rc.prosperityIndex ?? null,
            transaction_id: row.rc.transactionId ?? null,
          }
        : null,
      lxp_boost:
        row.lxpBoost?.startsAt && row.lxpBoost.endsAt
          ? {
              multiplier: row.lxpBoost.multiplier,
              starts_at: new Date(row.lxpBoost.startsAt).toISOString(),
              ends_at: new Date(row.lxpBoost.endsAt).toISOString(),
            }
          : null,
      item: item
        ? {
            item_id: item.itemId,
            name:
              lang === Language.ARABIC && item.nameAr
                ? item.nameAr
                : item.nameEn,
            exclusive: item.exclusive,
            asset_type: item.assetType ?? null,
            asset_id: item.assetId ?? null,
            status:
              item.status === DailyClaimItemStatus.GRANTED
                ? 'granted'
                : item.status === DailyClaimItemStatus.ALREADY_OWNED
                  ? 'already_owned'
                  : 'pending_catalog',
          }
        : null,
    };
  }
}
