import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { StorePurchaseService } from '../store/purchase/store-purchase.service';
import { WalletService } from '../wallet/wallet.service';
import { RenameCardStack } from './rename-card-stack.service';
import {
  RENAME_CARD_ITEM,
  RENAME_CARD_PACKS,
  renamePack,
  renamePackSku,
} from './rename-card.rules';
import { RenameCardSource } from './schemas/rename-card-credit.schema';

export const RENAME_PACK_UNKNOWN = 'RENAME_PACK_UNKNOWN';

export interface RenameCardPackView {
  cards: number;
  price_rg: number;
  sku: string;
}

export interface RenameCardsView {
  packs: RenameCardPackView[];
  rename_cards: number;
  rg: number;
}

export interface RenameCardPurchaseView {
  orderId: string;
  replay: boolean;
  cards: number;
  price_rg: number;
  rename_cards: number;
  balances: { rc: number; rg: number };
}

/**
 * M21 · STO-27 Rename Cards shop (Store Catalog #5): 1 / 3 / 5 cards for
 * 250 / 600 / 900 RG through the M17 purchase pipeline — the RG debit, the
 * order row, the RNC-001 stack and its audit row in one transaction; a retry
 * with the same key is one purchase. RG only, never RC, never discounted. Cards are used in
 * Garage › Rename (`POST /profile/rename`, M09/M16).
 */
@Injectable()
export class RenameCardService {
  constructor(
    private readonly purchase: StorePurchaseService,
    private readonly stack: RenameCardStack,
    @Inject(forwardRef(() => WalletService))
    private readonly wallet: WalletService,
  ) {}

  /** `GET /rename-cards`: the packs (server prices), the cards held and the RG balance. */
  async view(userId: string): Promise<RenameCardsView> {
    const [renameCards, balances] = await Promise.all([
      this.stack.count(userId),
      this.balances(userId),
    ]);
    return {
      packs: RENAME_CARD_PACKS.map((p) => ({
        cards: p.cards,
        price_rg: p.priceRg,
        sku: renamePackSku(p.cards),
      })),
      rename_cards: renameCards,
      rg: balances.rg,
    };
  }

  /** `POST /rename-cards/purchase`: buys one pack with RG. */
  async buy(
    userId: string,
    cards: number,
    idempotencyKey: string,
  ): Promise<RenameCardPurchaseView> {
    const pack = renamePack(cards);
    if (!pack) {
      throw new BadRequestException({
        code: RENAME_PACK_UNKNOWN,
        message: 'Rename Cards come in packs of 1, 3 or 5.',
      });
    }
    const { order, created } = await this.purchase.spend(
      {
        userId,
        key: idempotencyKey,
        sku: renamePackSku(pack.cards),
        kind: 'rename_card',
        itemCode: RENAME_CARD_ITEM,
        currency: 'RG',
        listPrice: pack.priceRg,
        price: pack.priceRg,
        deal: null,
        meta: { cards: pack.cards },
      },
      // Maulik §40: the stack moves only here, on the purchase session, so the
      // RG debit, the order and the cards are one transaction.
      async (session) => {
        await this.stack.add(
          {
            userId,
            qty: pack.cards,
            source: RenameCardSource.STORE,
            ref: `store:${userId}:${idempotencyKey}`,
          },
          session,
        );
        return [
          {
            itemCode: RENAME_CARD_ITEM,
            assetType: 'rename_card',
            assetId: 0,
            kit: false,
          },
        ];
      },
    );
    const [renameCards, balances] = await Promise.all([
      this.stack.count(userId),
      this.balances(userId),
    ]);
    return {
      orderId: String(order._id),
      replay: !created,
      cards: pack.cards,
      price_rg: pack.priceRg,
      rename_cards: renameCards,
      balances,
    };
  }

  private async balances(userId: string): Promise<{ rc: number; rg: number }> {
    const { data } = await this.wallet.getBalances(userId);
    return { rc: Number(data.totalRc ?? 0), rg: Number(data.totalRg ?? 0) };
  }
}
