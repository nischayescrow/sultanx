import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import { StorePurchaseService } from '../store/purchase/store-purchase.service';
import { StoreGrantService } from '../store/purchase/store-grant.service';
import {
  StoreOrderStatus,
  type StoreOrderGrantItem,
} from '../store/schemas/store-front.schema';
import { catalogItem } from '../catalog/catalog.data';
import { AssetType } from '../assetData/schemas/assetData.schema';
import type {
  LiveEventPurchasePort,
  LiveEventSetSpendRequest,
  LiveEventSetSpendResult,
} from './live-events-purchase.port';

/** M17's order collection (`StoreOrder`); read here only for "bought once". */
const STORE_ORDERS = 'store_orders';

/**
 * M17 adapter for the M24 Event Set seam (`LIVE_EVENT_PURCHASE`, Maulik §34):
 * one RG spend through the store pipeline = order + RG debit + every set item
 * granted (`StoreGrantService.grant` on the session) + the set on the
 * Captain's event row, in ONE transaction. An owned item aborts the whole
 * purchase (409 `ALREADY_OWNED`); `store.bundles_enabled` off refuses it
 * (403 `BUNDLES_PAUSED`). Never discounted by a store deal (`deal: null`: the
 * set price already carries its depth) and never RC.
 */
@Injectable()
export class M17EventSetPurchase implements LiveEventPurchasePort {
  private readonly logger = new Logger(M17EventSetPurchase.name);

  constructor(
    private readonly purchase: StorePurchaseService,
    private readonly grants: StoreGrantService,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async spend(
    req: LiveEventSetSpendRequest,
    apply: (session: ClientSession | null) => Promise<void>,
  ): Promise<LiveEventSetSpendResult> {
    const { order, created } = await this.purchase.spend(
      {
        userId: req.userId,
        key: req.idempotencyKey,
        sku: req.sku,
        kind: 'event_set',
        itemCode: null,
        currency: 'RG',
        listPrice: Math.max(req.listRg, req.rg),
        price: req.rg,
        deal: null,
        meta: {
          eventId: req.eventId,
          bundleId: req.bundleId,
          items: req.items,
        },
      },
      async (session) => {
        const granted: StoreOrderGrantItem[] = [];
        for (const code of req.items) {
          const item = catalogItem(code);
          if (!item) {
            throw new ConflictException({
              code: 'NOT_FOR_SALE',
              message: `${code} is not in the catalog`,
            });
          }
          granted.push(
            ...(await this.grants.grant(req.userId, item, req.at, session)),
          );
        }
        await apply(session);
        return granted;
      },
    );
    if (created) {
      // After the commit, as M17's own item purchase: the inventory (and car) caches.
      const car = req.items.some(
        (c) => catalogItem(c)?.type === AssetType.CAR_SKIN,
      );
      await this.grants
        .afterCommit(req.userId, car)
        .catch((e: unknown) =>
          this.logger.warn(
            `Cache refresh after Event Set order ${String(order._id)}: ${String(e)}`,
          ),
        );
    }
    return { orderId: String(order._id), created };
  }

  async ordered(userId: string, sku: string): Promise<boolean> {
    const n = await this.connection.collection(STORE_ORDERS).countDocuments(
      {
        userId: new Types.ObjectId(userId),
        sku,
        status: StoreOrderStatus.COMPLETE,
      },
      { limit: 1 },
    );
    return n > 0;
  }
}
