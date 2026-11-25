import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CATALOG_BY_CODE, type CatalogItem } from '../catalog/catalog.data';
import type { SubscriptionsConfig } from '../config/keys/subscriptions.schema';
import { CarConfigService } from '../car-config/car-config.service';
import { InboxService } from '../inbox/inbox.service';
import { InboxMessageType } from '../inbox/types/inbox.types';
import { NotifTriggerService } from '../notif/notif-trigger.service';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { FIELD_BY_TYPE } from '../player-inventory/inventory.fields';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { RedisService } from '../redis/redis.service';
import { TimedCarService } from '../store/rental/timed-car.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import {
  SubscriptionRepository,
  type SubscriptionRow,
} from './repositories/subscription.repository';
import type {
  SubscriptionReward,
  SubscriptionTerm,
} from './schemas/subscription.schema';

/** Ownership source of everything VIP grants (member car + kit, accessory, frame / title). */
export const VIP_SOURCE = 'vip';
/** VIP Name Frame / VIP Title (Subscriptions #9; Store Catalog: not for sale). */
export const VIP_IDENTITY_CODES = ['NFR-023', 'TTL-050'] as const;

const REWARD_LOCK_TTL_MS = 30_000;

/**
 * M19 · VIP member rewards (Subscriptions #7, #13, #16; Content Plan ›
 * Reward Plan · VIP):
 * - a VIP term that starts in month 1 of a season grants that season's
 *   Legendary member car with its full kit (once per season); one that
 *   starts in month 2 grants the season's Epic accessory (once per season);
 * - the VIP Name Frame (NFR-023) and Title (TTL-050) join the collection on
 *   the first term (they grey out on lapse: Garage #8, never removed);
 * - a refunded term takes back the car + kit and the accessory it granted;
 *   an equipped car falls back to an owned one and items placed on it stay
 *   owned (G07 timed-car removal; the rows are matched by source `vip`).
 * Granted items are kept forever otherwise (#13).
 */
@Injectable()
export class SubscriptionRewardService {
  private readonly logger = new Logger(SubscriptionRewardService.name);

  constructor(
    private readonly repo: SubscriptionRepository,
    private readonly timedCars: TimedCarService,
    private readonly inventory: PlayerInventoryService,
    private readonly carConfigs: CarConfigService,
    private readonly inbox: InboxService,
    private readonly notif: NotifTriggerService,
    private readonly analytics: ServerAnalyticsService,
    private readonly redis: RedisService,
  ) {}

  /**
   * Grants what a VIP term is owed (idempotent; safe to call again on every
   * sync and from the catch-up job). True when something new was granted.
   */
  async grantForTerm(
    sub: SubscriptionRow,
    term: SubscriptionTerm,
    cfg: SubscriptionsConfig,
    at: Date,
  ): Promise<boolean> {
    if (sub.kind !== 'vip' || term.revokedAt) return false;
    const userId = String(sub.userId);
    const lockKey = `sub:reward:${userId}`;
    const lockToken = randomUUID();
    if (!(await this.redis.tryLock(lockKey, lockToken, REWARD_LOCK_TTL_MS))) {
      return false; // another grant is running; the next sync / job catches up
    }
    try {
      let granted = await this.grantIdentity(userId, at);
      const want = this.rewardFor(term, cfg);
      if (want && !(await this.grantedThisSeason(userId, want))) {
        const item = CATALOG_BY_CODE.get(want.code);
        if (!item?.type || item.assetId === null) {
          this.logger.error(
            `member reward ${want.code} missing from the catalog (season ${want.season})`,
          );
        } else if (want.kind === 'car') {
          await this.grantCar(sub, term, item, want.season, at);
          granted = true;
        } else {
          await this.grantAccessory(sub, term, item, want.season, at);
          granted = true;
        }
      }
      return granted;
    } finally {
      await this.redis.unlock(lockKey, lockToken).catch(() => false);
    }
  }

  /** The reward a term is owed: month 1 → the season's car, month 2 → its accessory. */
  rewardFor(
    term: Pick<SubscriptionTerm, 'season' | 'seasonMonth'>,
    cfg: SubscriptionsConfig,
  ): { kind: 'car' | 'accessory'; code: string; season: number } | null {
    if (!term.season || !term.seasonMonth) return null;
    const r = cfg.member_rewards.find((x) => x.season === term.season);
    if (!r) return null;
    if (term.seasonMonth === 1 && r.car_code) {
      return { kind: 'car', code: r.car_code, season: term.season };
    }
    if (term.seasonMonth === 2 && r.accessory_code) {
      return { kind: 'accessory', code: r.accessory_code, season: term.season };
    }
    return null;
  }

  /** Takes back what a refunded term granted (Subscriptions #16). */
  async revokeTerm(sub: SubscriptionRow, term: SubscriptionTerm, at: Date) {
    const userId = String(sub.userId);
    for (const r of term.rewards ?? []) {
      if (r.revokedAt) continue;
      const item = CATALOG_BY_CODE.get(r.code);
      try {
        if (r.kind === 'car' && item) {
          await this.timedCars.remove(userId, item, VIP_SOURCE, {
            rows: r.rows,
            madeConfig: r.madeConfig,
          });
        } else {
          await this.removeAccessory(userId, r);
        }
        await this.repo.markRewardRevoked(
          String(sub._id),
          term.orderId,
          r.code,
          at,
        );
        this.logger.warn(
          `member reward revoked user=${userId} code=${r.code} order=${term.orderId}`,
        );
      } catch (error) {
        this.logger.error(
          `member reward revoke failed user=${userId} code=${r.code}: ${String(error)}`,
        );
        throw error;
      }
    }
  }

  // ------------------------------------------------------------------ grants

  private async grantCar(
    sub: SubscriptionRow,
    term: SubscriptionTerm,
    car: CatalogItem,
    season: number,
    at: Date,
  ) {
    const userId = String(sub.userId);
    const geometry = await this.timedCars.geometry(car);
    const instance = await this.timedCars.add(
      userId,
      car,
      VIP_SOURCE,
      at,
      geometry,
      null,
    );
    await this.timedCars.afterAdd(userId);
    const reward: SubscriptionReward = {
      kind: 'car',
      code: car.code,
      season,
      rows: instance.rows,
      madeConfig: instance.madeConfig,
      grantedAt: at,
    };
    await this.repo.pushReward(String(sub._id), term.orderId, reward);
    this.logger.log(
      `member car ${car.code} granted user=${userId} season=${season} order=${term.orderId}`,
    );
    const kitCount = car.kit?.length ?? 0;
    const carName = car.name ?? car.code;
    const ref = `member-car:${userId}:${car.code}`;
    // NT-019 (Notifications Copy): Inbox kept for the life of the account + push.
    await this.inbox
      .write({
        userId,
        type: InboxMessageType.MEMBER_CAR,
        sourceRef: ref,
        vars: { car_name: carName, kit_count: kitCount },
        deeplink: `sultanx://garage/car/${car.assetId}`,
      })
      .catch((e: unknown) =>
        this.logger.warn(`NT-019 inbox not written: ${String(e)}`),
      );
    await this.notif
      .push({
        userId,
        nt: 'NT-019',
        variant: 'A',
        triggerRef: ref,
        vars: { car_name: carName, kit_count: kitCount, id: car.assetId! },
      })
      .catch((e: unknown) =>
        this.logger.warn(`NT-019 push not sent: ${String(e)}`),
      );
    this.analytics.emit({
      name: 'car_acquired',
      userId,
      params: {
        car_model: car.modelCode ?? '',
        car_theme: car.code,
        rarity: car.rarity ?? '',
        source: 'member_car',
        kit_items: kitCount,
        rc_price: 0,
        rg_price: 0,
      },
    });
  }

  private async grantAccessory(
    sub: SubscriptionRow,
    term: SubscriptionTerm,
    item: CatalogItem,
    season: number,
    at: Date,
  ) {
    const userId = String(sub.userId);
    const field = FIELD_BY_TYPE.get(item.type as AssetType)?.own;
    const rows: { field: string; assetId: number }[] = [];
    if (field) {
      const added = await this.inventory.pushOwnedIfAbsent(
        userId,
        field,
        {
          assetId: item.assetId!,
          isNew: true,
          source: VIP_SOURCE,
          acquiredAt: at,
        },
        null,
      );
      if (added) rows.push({ field, assetId: item.assetId! });
      await this.inventory.refreshCaches(userId);
    }
    await this.repo.pushReward(String(sub._id), term.orderId, {
      kind: 'accessory',
      code: item.code,
      season,
      rows,
      madeConfig: false,
      grantedAt: at,
    });
    this.logger.log(
      `member accessory ${item.code} granted user=${userId} season=${season} order=${term.orderId}`,
    );
  }

  /** VIP Name Frame + Title: owned from the first VIP term (greyed while not VIP). */
  private async grantIdentity(userId: string, at: Date): Promise<boolean> {
    let added = false;
    for (const code of VIP_IDENTITY_CODES) {
      const item = CATALOG_BY_CODE.get(code);
      const field = item?.type ? FIELD_BY_TYPE.get(item.type)?.own : undefined;
      if (!item || item.assetId === null || !field) continue;
      if (
        await this.inventory.pushOwnedIfAbsent(
          userId,
          field,
          {
            assetId: item.assetId,
            isNew: true,
            source: VIP_SOURCE,
            acquiredAt: at,
          },
          null,
        )
      ) {
        added = true;
      }
    }
    if (added) await this.inventory.refreshCaches(userId);
    return added;
  }

  private async removeAccessory(userId: string, r: SubscriptionReward) {
    if (!r.rows.length) return;
    await this.inventory.pullTimedRows(userId, r.rows, VIP_SOURCE);
    await this.inventory.refreshCaches(userId);
    // Placed on a car: the slot empties (the item left the collection).
    const slotOf = new Map(
      [...FIELD_BY_TYPE.values()]
        .filter((f) => f.car)
        .map((f) => [f.own as string, f.car as string]),
    );
    const lent = r.rows
      .filter((row) => slotOf.has(row.field))
      .map((row) => ({ slot: slotOf.get(row.field)!, assetId: row.assetId }));
    if (lent.length) {
      await this.carConfigs.removeTimedCar(userId, 0, 0, false, lent);
    }
  }

  /** A not-refunded grant of this season's reward (any VIP term of the Captain). */
  private async grantedThisSeason(
    userId: string,
    want: { kind: 'car' | 'accessory'; code: string; season: number },
  ): Promise<boolean> {
    const subs = await this.repo.findByUser(userId, ['vip']);
    return subs.some((s) =>
      s.terms.some((t) =>
        (t.rewards ?? []).some(
          (r) =>
            r.kind === want.kind &&
            r.season === want.season &&
            r.code === want.code &&
            !r.revokedAt,
        ),
      ),
    );
  }
}
