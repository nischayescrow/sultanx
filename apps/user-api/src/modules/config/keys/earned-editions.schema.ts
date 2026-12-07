import { isDeepStrictEqual } from 'node:util';
import * as z from 'zod';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { CATALOG_BY_CODE } from '@/modules/catalog/catalog.data';
import { EARNED_EDITION_RC } from '@/modules/catalog/catalog.rules';
import { storeItem } from '@/modules/store/front/store-items';

/**
 * `earned_editions` key (M21 · STO-28; Store Catalog #4, Categories #25,
 * Tycoon Economy; Maulik §37 / §38): the live-ops Earned Edition roster.
 *
 * - **Empty by default.** The GDD roster (SX-093) is not authored yet
 *   (Ashish §30); live ops lists the season's items here, with no app update.
 * - A row points at a store item in an Earned Edition category (Drift Trail,
 *   Decal or Name Frame: Content Plan CNT-17a–c) and sets its price,
 *   5,000–10,000 RC (Store Catalog #4).
 * - While listed, the store sells it **RC only** at that price: never RG,
 *   never discounted (Discount Engine #1, #3, #5). It keeps its normal rarity
 *   and gets the "Earned" badge (`earnedEdition`, card tag EARNED), the
 *   Spotlight Earned Edition slot and `GET /store/earned`.
 * - Items that are never sold (rewards, kits, Day 7, VIP …) can't be listed.
 * - BF25: `golive_at` schedules a row (NT-022 release push).
 */

/** Earned Edition categories (Content Plan CNT-17a–c). */
export const EARNED_EDITION_TYPES: ReadonlySet<AssetType> = new Set([
  AssetType.DRIFT_TRAIL,
  AssetType.DECAL,
  AssetType.NAME_FRAME,
]);

const [RC_MIN, RC_MAX] = EARNED_EDITION_RC;

/** Why a code can't be an Earned Edition, or null. */
export function earnedEditionIssue(code: string): string | null {
  const item = CATALOG_BY_CODE.get(code);
  if (!item) return `${code} is not in the catalog`;
  if (!item.type || !EARNED_EDITION_TYPES.has(item.type)) {
    return `${code} is not a Drift Trail, Decal or Name Frame (Content Plan CNT-17a–c)`;
  }
  if (!storeItem(code)) return `${code} is never sold in the store`;
  return null;
}

export const earnedEditionsSchema = z
  .strictObject({
    items: z
      .array(
        z.strictObject({
          item: z
            .string()
            .regex(/^[A-Z]{3}-\d{3}$/, 'expected an item id PREFIX-###'),
          /** RC only, 5,000–10,000 RC (Store Catalog #4). */
          price_rc: z.number().int().min(RC_MIN).max(RC_MAX),
          /**
           * BF25 · NT-022 (Notifications Triggers "Scheduler: EE golive"):
           * when the row goes live. Before it the item is not an Earned
           * Edition yet (it sells as before); at it every Captain active in
           * the last 14 days gets the NT-022 push + Inbox note. No value =
           * live now and no NT-022 (rows listed before BF25).
           */
          golive_at: z.iso.datetime().optional(),
        }),
      )
      // Engineering cap, not a GDD rule (the GDD plans 1–2 per season).
      .max(50),
  })
  .superRefine((cfg, ctx) => {
    const seen = new Set<string>();
    cfg.items.forEach((row, i) => {
      if (seen.has(row.item)) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', i, 'item'],
          message: `${row.item} is listed twice`,
        });
      }
      seen.add(row.item);
      const issue = earnedEditionIssue(row.item);
      if (issue) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', i, 'item'],
          message: issue,
        });
      }
    });
  });

export type EarnedEditionsConfig = z.infer<typeof earnedEditionsSchema>;

export const EARNED_EDITIONS_DEFAULTS: EarnedEditionsConfig = { items: [] };

/** Earned Edition rows set prices: any change needs LEAD approval (admin decisions 2026-10-22: prices). */
export function earnedEditionPriceChange(
  next: EarnedEditionsConfig,
  current: EarnedEditionsConfig,
): string | null {
  return isDeepStrictEqual(next.items, current.items)
    ? null
    : 'Earned Edition prices';
}
