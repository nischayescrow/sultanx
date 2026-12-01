import { catalogItem } from '../catalog/catalog.data';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import type { MongoEntity } from '@/types/common.type';
import { ClockService } from '../clock/clock.service';
import { RemoteConfigService } from '../config/config.service';
import type {
  DailyRewardConfig,
  DailyRotationItem,
} from '../config/keys/daily-reward.schema';
import { AbHooksService } from '../ab-hooks/ab-hooks.service';
import { WalletService } from '../wallet/wallet.service';
import { LedgerAsset, WalletSource } from '../wallet/types/wallet.type';
import { LxpBoostService } from '../lxp-boost/lxp-boost.service';
import { LxpBoostSource } from '../lxp-boost/types/lxp-boost.types';
import { AssetDataService, assetRefKey } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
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
  DailyClaimRentalStatus,
  DailyClaimStatus,
} from './schemas/daily-claim.schema';
import {
  DAILY_RENTAL_GRANTER,
  type DailyRentalGranter,
  dailyRentalKey,
} from './daily-rental.hook';
import {
  addDays,
  CALENDAR_DAYS,
  calendarDayOf,
  type CalendarDay,
  type DayReward,
  dayStateOf,
  hasReward,
  rewardFor,
  startedWeekChanges,
  type WeekPlan,
  weekPlanFor,
} from './calendar/daily-calendar';
import type {
  DailyCalendarView,
  DailyClaimView,
  DailyItemView,
  DailyWeekScheduleRow,
} from './types/daily-calendar.types';

type ClaimRow = MongoEntity<DailyClaim>;

export const DAILY_REWARD_LOCKED = 'DAILY_REWARD_LOCKED';
export const DAILY_WEEK_STARTED = 'DAILY_WEEK_STARTED';

/** Ledger idempotency key of a day's RC grant (T27). */
export function dailyBonusKey(userId: string, dayKey: string): string {
  return `daily_bonus:${userId}:${dayKey}`;
}

/** Unique key of a Day 7 exclusive grant: once per player, ever (DR R12). */
export function dailyExclusiveKey(userId: string, itemId: string): string {
  return `daily_exclusive:${userId}:${itemId}`;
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
 *   start on claim. Day 3 / Day 7 take the week's cosmetics and Day 5 the
 *   week's drop-car rental (`daily_reward_weeks`): every Mon–Sun week stands
 *   alone, with no loop and no fallback (DR R4, R12–R15, MF4); a week without
 *   items gives the fixed days only. One reward per day (DR R13).
 * - Day 5 is recorded on the server; the rental itself is granted through
 *   `DAILY_RENTAL_GRANTER` once the rental system exists (M17), until then
 *   `pending_rental_system` (see `daily-rental.hook.ts`).
 * - One claim per player per day: the request that completes the row gets
 *   200; a repeat (or a parallel request) gets 400 DAILY_REWARD_LOCKED. A
 *   retry of an unfinished (pending) row finishes it.
 * - An item the player already earned is not granted again (`already_owned`).
 *   A Day 7 exclusive also carries a unique grant key, so it is granted at
 *   most once per player even under a bad config (DR R12).
 * - A week's items are frozen once the week has started (guard below).
 */
@Injectable()
export class DailyCalendarService implements OnModuleInit {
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
    @Optional()
    @Inject(DAILY_RENTAL_GRANTER)
    private readonly rentals?: DailyRentalGranter,
    // BF16 (PC-2): EX-006 Day 1 / Day 4 RC shape per Captain and week.
    @Optional() private readonly abHooks?: AbHooksService,
  ) {}

  /**
   * BF16 EX-006: the fixed days of the Captain's week starting at
   * `weekStart` (the A/B arm's Day 1 / Day 4 RC, else the live ones).
   */
  private async weekConfig(
    userId: string,
    weekStart: Date,
    config: DailyRewardConfig,
  ): Promise<DailyRewardConfig> {
    if (!this.abHooks) return config;
    return (await this.abHooks.dailyRewardFor(userId, weekStart, config))
      .config;
  }

  /** BF16 EX-006 exposure: the Captain's Day 1 claim while in the test (EV-011 day 1). */
  private async exposeDailyShape(userId: string, row: ClaimRow): Promise<void> {
    if (!this.abHooks || row.day !== 1) return;
    const arm = await this.abHooks.dailyShape(
      userId,
      this.clock.startOfWeek(new Date(row.claimedAt)),
      await this.config.get('daily_reward'),
    );
    if (arm) await this.abHooks.exposeDailyShape(userId, arm.variant);
  }

  onModuleInit(): void {
    // DR R4: each week's items are set before that week starts.
    this.config.registerGuard('daily_reward_weeks', (next, current, at) => {
      const issues = startedWeekChanges(next, current, this.clock.weekKey(at));
      if (issues.length > 0) {
        throw new BadRequestException({
          message: `A started week cannot change: ${issues.join('; ')}`,
          code: DAILY_WEEK_STARTED,
          issues: issues.map((issue) => {
            const [path, ...rest] = issue.split(': ');
            return { path, message: rest.join(': ') };
          }),
        });
      }
    });
  }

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
      const [config, weeks, store] = await Promise.all([
        this.config.get('daily_reward'),
        this.config.get('daily_reward_weeks'),
        this.config.get('store'),
      ]);
      const day = calendarDayOf(dayKey, weekKey);
      const plan = weekPlanFor(weeks, weekKey, store.drops);
      const week = await this.weekConfig(
        userId,
        this.clock.startOfWeek(at),
        config,
      );
      const reward = rewardFor(week, day, plan.items, plan.day5);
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
        isoWeek: plan.iso_week,
        launchWeek: reward.rotating ? plan.launch_week : null,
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
          ? this.plannedItem(userId, reward.item, reward.exclusive, owned)
          : null,
        rental: reward.rental
          ? {
              carId: reward.rental.car_id,
              minutes: reward.rental.minutes,
              // Use before the Monday reset (Car Trial & Rental R12).
              useBy: new Date(
                this.clock.startOfWeek(at).getTime() + 7 * 86_400_000,
              ),
              grantKey: dailyRentalKey(userId, plan.iso_week),
              status: DailyClaimRentalStatus.PENDING_RENTAL_SYSTEM,
              rentalId: null,
            }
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
    await this.exposeDailyShape(userId, completed);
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

  /** LOB-03 calendar: the current Mon–Sun week for this player (no week selector, MF4). */
  async calendar(userId: string, lang: Language): Promise<DailyCalendarView> {
    const at = this.clock.now();
    const todayKey = this.clock.dayKey(at);
    const weekKey = this.clock.weekKey(at);
    const [base, weeks, store] = await Promise.all([
      this.config.get('daily_reward'),
      this.config.get('daily_reward_weeks'),
      this.config.get('store'),
    ]);
    const plan = weekPlanFor(weeks, weekKey, store.drops);
    const config = await this.weekConfig(
      userId,
      this.clock.startOfWeek(at),
      base,
    );

    const [rows, firstClaimDone, activeBoost] = await Promise.all([
      this.claims.findInRange(userId, weekKey, addDays(weekKey, 6)),
      this.claims.existsForUser(userId),
      this.boosts.active(userId, at),
    ]);
    const byDay = new Map(rows.map((r) => [r.dayKey, r]));

    const days = CALENDAR_DAYS.map((day) => {
      const reward = rewardFor(config, day, plan.items, plan.day5);
      const dayKey = addDays(weekKey, day - 1);
      const claim = byDay.get(dayKey);
      return {
        day,
        day_key: dayKey,
        state: dayStateOf({
          dayKey,
          todayKey,
          claimed: claim !== undefined,
          hasReward: hasReward(reward),
        }),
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
        rental: reward.rental,
        claim_id: claim ? String(claim._id) : null,
      };
    });

    return {
      server_time: at.toISOString(),
      today_key: todayKey,
      today: calendarDayOf(todayKey, weekKey),
      reset_at: this.clock.startOfNextDay(at).toISOString(),
      week_start: weekKey,
      iso_week: plan.iso_week,
      has_weekly_items: plan.items !== null,
      first_claim_done: firstClaimDone,
      active_lxp_boost: activeBoost,
      days,
    };
  }

  /**
   * ADM-44: the next `count` weeks from the current one on the server clock,
   * with where their Day 3/5/7 items come from. `source: none` = fixed days
   * only (the admin shows it as a warning).
   */
  async schedule(count: number): Promise<DailyWeekScheduleRow[]> {
    const current = this.clock.weekKey(this.clock.now());
    const [weeks, store] = await Promise.all([
      this.config.get('daily_reward_weeks'),
      this.config.get('store'),
    ]);
    return Array.from({ length: count }, (_, i) =>
      scheduleRow(
        weekPlanFor(weeks, addDays(current, i * 7), store.drops),
        i === 0,
      ),
    );
  }

  /**
   * BF17 (NT-001 local notification, PC-2): today and the next `count − 1`
   * server days with their reward, its English name (the NT-001 Fallback
   * `{reward_name}`), whether the day is claimed and how many days of the
   * same Mon–Sun week were claimed before it. Read only.
   */
  async upcomingDays(userId: string, count: number): Promise<DailyDayInfo[]> {
    const now = this.clock.now();
    const today = this.clock.startOfDay(now);
    const starts = Array.from(
      { length: count },
      (_, i) => new Date(today.getTime() + i * 86_400_000),
    );
    const keys = starts.map((s) => this.clock.dayKey(s));
    const firstWeek = this.clock.weekKey(today);
    const [config, weeks, store, rows] = await Promise.all([
      this.config.get('daily_reward'),
      this.config.get('daily_reward_weeks'),
      this.config.get('store'),
      this.claims.findInRange(userId, firstWeek, keys[keys.length - 1]),
    ]);
    const claimed = new Set(rows.map((r) => r.dayKey));
    // BF16 EX-006: each Mon–Sun week with the Captain's own Day 1 / Day 4 RC.
    const byWeek = new Map<string, DailyRewardConfig>();
    for (const s of starts) {
      const wk = this.clock.weekKey(s);
      if (!byWeek.has(wk)) {
        byWeek.set(
          wk,
          await this.weekConfig(userId, this.clock.startOfWeek(s), config),
        );
      }
    }
    return starts.map((startsAt, i) => {
      const dayKey = keys[i];
      const weekKey = this.clock.weekKey(startsAt);
      const day = calendarDayOf(dayKey, weekKey);
      const plan = weekPlanFor(weeks, weekKey, store.drops);
      const reward = rewardFor(
        byWeek.get(weekKey) ?? config,
        day,
        plan.items,
        plan.day5,
      );
      let before = 0;
      for (const k of claimed) if (k >= weekKey && k < dayKey) before++;
      return {
        dayKey,
        day,
        startsAt,
        endsAt: this.clock.startOfNextDay(startsAt),
        rc: reward.rc,
        rewardName: rewardNameEn(reward),
        claimed: claimed.has(dayKey),
        claimedBeforeInWeek: before,
      };
    });
  }

  private plannedItem(
    userId: string,
    item: DailyRotationItem,
    exclusive: boolean,
    owned: boolean,
  ): NonNullable<DailyClaim['item']> {
    return {
      ...(exclusive && !owned
        ? { grantKey: dailyExclusiveKey(userId, item.item_id) }
        : {}),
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

    let rental = row.rental;
    if (
      rental &&
      rental.status === DailyClaimRentalStatus.PENDING_RENTAL_SYSTEM &&
      this.rentals
    ) {
      // Idempotent on the weekly key, so a retry never grants twice.
      const granted = await this.rentals.grant({
        userId,
        carId: rental.carId,
        minutes: rental.minutes,
        useBy: new Date(rental.useBy),
        idempotencyKey: rental.grantKey,
        claimId: String(row._id),
      });
      rental = {
        ...rental,
        status: DailyClaimRentalStatus.GRANTED,
        rentalId: granted.rentalId,
      };
    }

    return { rc, lxpBoost, item, rental };
  }

  /**
   * M17: Day 5 claims recorded before the rental system existed get their
   * rental now (only while it can still start, before `useBy`). Idempotent
   * on the weekly key; run by the store job and on boot.
   */
  async grantPendingRentals(limit = 200): Promise<number> {
    if (!this.rentals) return 0;
    const rows = await this.claims.findPendingRentals(this.clock.now(), limit);
    let n = 0;
    for (const row of rows) {
      if (!row.rental) continue;
      try {
        const granted = await this.rentals.grant({
          userId: String(row.userId),
          carId: row.rental.carId,
          minutes: row.rental.minutes,
          useBy: new Date(row.rental.useBy),
          idempotencyKey: row.rental.grantKey,
          claimId: String(row._id),
        });
        await this.claims.setRentalGranted(row._id, granted.rentalId);
        n++;
      } catch (e) {
        this.logger.warn(
          `Day 5 rental backfill for claim ${String(row._id)} failed: ${String(e)}`,
        );
      }
    }
    return n;
  }

  /**
   * Grants the cosmetic through inventory when the rotation entry maps to a
   * catalog row (a legacy row, or the M15 item master by its GDD item id);
   * otherwise records it for the catalog backfill.
   */
  private async grantItem(
    userId: string,
    row: ClaimRow,
    claimItem: NonNullable<DailyClaim['item']>,
  ): Promise<DailyClaimItemStatus> {
    let item = claimItem;
    if (item.assetType === null || item.assetId === null) {
      const master = catalogItem(String(item.itemId ?? ''));
      if (!master?.type || master.assetId === null) {
        return DailyClaimItemStatus.PENDING_CATALOG;
      }
      item = { ...item, assetType: master.type, assetId: master.assetId };
    }
    const assetType = item.assetType as AssetType;
    const assetId = item.assetId as number;
    const docs = await this.assetData.fetchFullDocs([{ assetType, assetId }]);
    const asset = docs.get(assetRefKey(assetType, assetId));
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
        grantSource: 'daily',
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
        reward_type: row.item
          ? 'cosmetic'
          : row.rental
            ? 'rental'
            : row.rc
              ? 'rc'
              : 'lxp_boost',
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
      iso_week: row.isoWeek ?? null,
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
      rental: row.rental
        ? {
            car_id: row.rental.carId,
            minutes: row.rental.minutes,
            use_by: new Date(row.rental.useBy).toISOString(),
            status:
              row.rental.status === DailyClaimRentalStatus.GRANTED
                ? 'granted'
                : 'pending_rental_system',
          }
        : null,
    };
  }
}

function scheduleRow(plan: WeekPlan, current: boolean): DailyWeekScheduleRow {
  const items = plan.items;
  const pick = (day: 'day3' | 'day7') =>
    items ? { item_id: items[day].item_id, name: items[day].name.en } : null;
  return {
    iso_week: plan.iso_week,
    week_start: plan.week_key,
    current,
    source: plan.source,
    launch_week: plan.launch_week,
    day3: pick('day3'),
    // NEW-3: the car is this week's drop car (auto); only the minutes are set.
    day5: { car_id: plan.day5.car_id, minutes: plan.day5.minutes },
    day7: pick('day7'),
    warning:
      !items && plan.day5.car_id === null
        ? 'No items: fixed days only'
        : !items
          ? 'No Day 3 / Day 7 items this week'
          : plan.day5.car_id === null
            ? 'No drop car: Day 5 has no reward'
            : null,
  };
}

/** BF17: one server day of the calendar for the NT-001 local notification. */
export interface DailyDayInfo {
  dayKey: string;
  day: CalendarDay;
  startsAt: Date;
  /** The next daily reset (NT-001 expiry). */
  endsAt: Date;
  /** Base RC (Days 1 and 4); 0 on the other days. */
  rc: number;
  /** English reward name; null when the day gives nothing (DR R16). */
  rewardName: string | null;
  claimed: boolean;
  claimedBeforeInWeek: number;
}

/** English name of a day's reward (NT-001 Fallback `{reward_name}`). */
export function rewardNameEn(reward: DayReward): string | null {
  if (reward.rc > 0) return `${reward.rc} RC`;
  if (reward.lxp_boost) {
    const h = Math.round((reward.lxp_boost.duration_s / 3600) * 10) / 10;
    return `${reward.lxp_boost.multiplier}× LXP boost (${h} h)`;
  }
  if (reward.item) return reward.item.name.en;
  if (reward.rental) {
    const car = catalogItem(reward.rental.car_id)?.name ?? 'drop car';
    return `${car} rental (${reward.rental.minutes} min)`;
  }
  return null;
}
