import { Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import type {
  BattlePassPurchasePort,
  BattlePassSpendRequest,
  BattlePassSpendResult,
} from '../../battle-pass/battle-pass-purchase.port';
import { StorePurchaseService } from './store-purchase.service';

/**
 * M17 adapter for Kanak's M23 seam (`BATTLE_PASS_PURCHASE`): Battle Pass
 * Premium (1,200 RG), Premium Plus (1,450 RG = Premium + 10 tiers) and
 * catch-up are RG spends through the store pipeline: order + RG debit + the
 * pass's own `apply` (Premium flag, tiers, payout flag) in ONE transaction.
 * The interface is unchanged. Never discounted (Discount Engine #5: the
 * pipeline refuses a deal on `bp:` SKUs) and never RC.
 */
@Injectable()
export class M17BattlePassPurchase implements BattlePassPurchasePort {
  constructor(private readonly purchase: StorePurchaseService) {}

  async spend(
    req: BattlePassSpendRequest,
    apply: (session: ClientSession | null) => Promise<void>,
  ): Promise<BattlePassSpendResult> {
    const { order, created } = await this.purchase.spend(
      {
        userId: req.userId,
        key: req.idempotencyKey,
        sku: req.sku,
        kind: 'battle_pass',
        itemCode: null,
        currency: 'RG',
        listPrice: req.rg,
        price: req.rg,
        deal: null,
        meta: { passId: req.passId, kind: req.kind, tiers: req.tiers },
      },
      async (session) => {
        await apply(session);
        return [];
      },
    );
    return { orderId: String(order._id), created };
  }
}
