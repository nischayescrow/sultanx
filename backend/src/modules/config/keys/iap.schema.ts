import * as z from 'zod';
import { localizedText } from './localized-text';

/** Play product id: lower case, digits, `.` and `_` (Play Console rule). */
export const IAP_PRODUCT_ID = /^[a-z0-9][a-z0-9._]{0,99}$/;

const packSchema = z.strictObject({
  /** Stable pack id (`handful` … `treasury`). */
  id: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
  /** Store name (Currency System › RG Packs: Handful · Pouch · Sack · Chest · Hoard · Treasury). */
  name: localizedText(40),
  /** Google Play product id (consumable). */
  product_id: z.string().regex(IAP_PRODUCT_ID),
  /**
   * USD list price (Currency System › RG Packs). Server side only: analytics
   * (EV-006 `usd`). The client shows the store-localised price from the
   * billing SDK; RG per $ is never shown.
   */
  usd: z.number().positive().max(1000),
  /** RG granted (before the VIP +10 %). */
  rg: z.number().int().min(1).max(1_000_000),
  /** Bonus vs base shown on the card (0 = 'Base'). */
  bonus_pct: z.number().int().min(0).max(100),
  /** Card flag (Store Design #4: 'Popular' on $9.99, 'Best value' on $99.99). */
  flag: z.enum(['popular', 'best_value']).nullable(),
  enabled: z.boolean(),
});

/**
 * `iap` key (M18 · Payments): the RG pack ladder and its Play product ids
 * (Currency System › RG Packs; Store Design #4). Packs and product ids are
 * live-ops config; any pack change needs LEAD approval (prices). The VIP
 * bonus is Sultan's VIP Circle +10 % RG on every pack (Currency #4; the
 * membership itself is M19).
 */
export const iapSchema = z
  .strictObject({
    packs: z.array(packSchema).min(1).max(12),
    vip_bonus_pct: z.number().int().min(0).max(100),
  })
  .superRefine((cfg, ctx) => {
    const ids = new Set<string>();
    const products = new Set<string>();
    cfg.packs.forEach((p, i) => {
      if (ids.has(p.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['packs', i, 'id'],
          message: `duplicate pack id ${p.id}`,
        });
      }
      if (products.has(p.product_id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['packs', i, 'product_id'],
          message: `duplicate product id ${p.product_id}`,
        });
      }
      ids.add(p.id);
      products.add(p.product_id);
    });
  });

export type IapConfig = z.infer<typeof iapSchema>;
export type IapPackConfig = IapConfig['packs'][number];

const pack = (
  id: string,
  name: string,
  usd: number,
  rg: number,
  bonus_pct: number,
  flag: IapPackConfig['flag'],
): IapPackConfig => ({
  id,
  name: { en: name, ar: null },
  // Product ids follow the Analytics doc's sku examples (EV-006 `rg_1999`,
  // first_purchase_sku `rg_499`): rg_ + USD cents.
  product_id: `rg_${String(Math.round(usd * 100)).padStart(3, '0')}`,
  usd,
  rg,
  bonus_pct,
  flag,
  enabled: true,
});

/** Currency System › RG Packs (signed off). */
export const IAP_DEFAULTS: IapConfig = {
  packs: [
    pack('handful', 'Handful', 0.99, 100, 0, null),
    pack('pouch', 'Pouch', 4.99, 550, 9, null),
    pack('sack', 'Sack', 9.99, 1200, 19, 'popular'),
    pack('chest', 'Chest', 19.99, 2600, 29, null),
    pack('hoard', 'Hoard', 49.99, 7000, 39, null),
    pack('treasury', 'Treasury', 99.99, 15000, 49, 'best_value'),
  ],
  vip_bonus_pct: 10,
};

/** Any pack or VIP bonus change is a price change: LEAD approval. */
export function iapPriceChange(
  next: IapConfig,
  current: IapConfig,
): string | null {
  return JSON.stringify(next) === JSON.stringify(current)
    ? null
    : 'RG packs (prices / product ids)';
}
