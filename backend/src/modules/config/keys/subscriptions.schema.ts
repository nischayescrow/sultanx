import * as z from 'zod';
import { AssetType } from '../../assetData/schemas/assetData.schema';
import { CATALOG_BY_CODE } from '../../catalog/catalog.data';
import { localizedText } from './localized-text';
import { IAP_PRODUCT_ID } from './iap.schema';

/**
 * Stored subscription kinds (Server & Backend #13, GDD 2026-11-24): VIP is
 * stored as `vip`; the old `circle` / `sultans_circle` values are read as
 * aliases for one release.
 */
export const SUBSCRIPTION_KINDS = ['falcon', 'royal', 'vip'] as const;
export type SubscriptionKind = (typeof SUBSCRIPTION_KINDS)[number];
export const VAULT_KINDS: readonly SubscriptionKind[] = ['falcon', 'royal'];

/** Server & Backend #13: old VIP values accepted as aliases for one release. */
export const VIP_KIND_ALIASES: Readonly<Record<string, SubscriptionKind>> = {
  circle: 'vip',
  sultans_circle: 'vip',
  vip: 'vip',
};

/** `vip` for the old VIP values; the kind itself otherwise; null when unknown. */
export function normalizeSubscriptionKind(
  value: unknown,
): SubscriptionKind | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (VIP_KIND_ALIASES[v]) return VIP_KIND_ALIASES[v];
  return (SUBSCRIPTION_KINDS as readonly string[]).includes(v)
    ? (v as SubscriptionKind)
    : null;
}

/**
 * Player sub_status (Analytics user property; Notifications SG-06 / SG-07)
 * from the kinds held: falcon / royal / both / vip / vip+royal / … / none.
 * VIP leads ("vip", "vip+royal", "vip+falcon", "vip+both").
 */
export function subStatusOf(kinds: Iterable<SubscriptionKind>): string {
  const held = new Set(kinds);
  const vault =
    held.has('falcon') && held.has('royal')
      ? 'both'
      : held.has('falcon')
        ? 'falcon'
        : held.has('royal')
          ? 'royal'
          : null;
  if (held.has('vip')) return vault ? `vip+${vault}` : 'vip';
  return vault ?? 'none';
}

const kindSchema = z.preprocess(
  (v) => normalizeSubscriptionKind(v) ?? v,
  z.enum(SUBSCRIPTION_KINDS),
);

const productSchema = z.strictObject({
  /** falcon · royal · vip (old `circle` read as `vip`). */
  kind: kindSchema,
  /** Google Play subscription product id. */
  product_id: z.string().regex(IAP_PRODUCT_ID),
  /** Store name (Falcon Vault · Royal Vault · Sultan's VIP Circle). */
  name: localizedText(40),
  /** USD list price (server side only: analytics); the client shows the store price. */
  usd: z.number().positive().max(1000),
  /** Billing cycle = the term (Subscriptions #12): Falcon weekly, Royal and VIP monthly. */
  period: z.enum(['week', 'month']),
  /** RG on purchase and on each renewal (Subscriptions #5). */
  instant_rg: z.number().int().min(0).max(100_000),
  /** RG per daily claim (Subscriptions #1–3). */
  daily_rg: z.number().int().min(0).max(100_000),
  /** Daily claims per term: Falcon 6, Royal 30 whatever the month length (#2, #12). */
  claims: z.number().int().min(0).max(31),
  enabled: z.boolean(),
});

/** One season's member rewards (Subscriptions #7; Content Plan › Reward Plan · VIP). */
const memberRewardSchema = z.strictObject({
  /** Season number on `season_calendar` (1 = soft launch, Jan 2027; 2 = Ramadan season). */
  season: z.number().int().min(1),
  /** Month 1 (on join or renewal): the Legendary member car (CAR-M##, with its kit). */
  car_code: z
    .string()
    .regex(/^CAR-M\d{2}$/)
    .nullable(),
  /** Month 2: the Epic member accessory (Rims → Exhaust FX → Neon Underglow; no trails). */
  accessory_code: z
    .string()
    .regex(/^(RIM|EXH|UGL)-(\d{3}|M\d{2})$/)
    .nullable(),
});

const ACCESSORY_TYPES = new Set<AssetType>([
  AssetType.RIM,
  AssetType.EXHAUST_FX,
  AssetType.NEON_UNDERGLOW,
]);

/**
 * `subscriptions` key (M19 · Subscriptions: Vaults and Sultan's VIP Circle).
 * Prices are signed off (Subscriptions overview): any product change is a
 * price change (LEAD approval). VIP grants no currency and no subscription
 * ever grants RC (Subscriptions #3, Currency #1): the schema refuses RG on a
 * `vip` product.
 */
export const subscriptionsSchema = z
  .strictObject({
    products: z.array(productSchema).min(1).max(6),
    /** LOB-06 lobby card (Subscriptions #11; Onboarding #5). */
    offer_card: z.strictObject({
      /** From Match N (completed matches). */
      min_matches: z.number().int().min(0).max(1000),
      /** At most once per N days. */
      every_days: z.number().int().min(1).max(90),
      /** Dismiss = N days quiet. */
      dismiss_days: z.number().int().min(1).max(365),
    }),
    member_rewards: z.array(memberRewardSchema).max(60),
  })
  .superRefine((cfg, ctx) => {
    const kinds = new Set<string>();
    const products = new Set<string>();
    cfg.products.forEach((p, i) => {
      if (kinds.has(p.kind)) {
        ctx.addIssue({
          code: 'custom',
          path: ['products', i, 'kind'],
          message: `duplicate kind ${p.kind}`,
        });
      }
      if (products.has(p.product_id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['products', i, 'product_id'],
          message: `duplicate product id ${p.product_id}`,
        });
      }
      kinds.add(p.kind);
      products.add(p.product_id);
      if (p.kind === 'vip' && (p.instant_rg > 0 || p.daily_rg > 0)) {
        ctx.addIssue({
          code: 'custom',
          path: ['products', i],
          message: 'VIP grants no currency (Subscriptions #6)',
        });
      }
      if (p.kind !== 'vip' && (p.claims < 1 || p.daily_rg < 1)) {
        ctx.addIssue({
          code: 'custom',
          path: ['products', i, 'claims'],
          message: 'a vault needs daily claims and daily RG',
        });
      }
    });
    const seasons = new Set<number>();
    cfg.member_rewards.forEach((r, i) => {
      if (seasons.has(r.season)) {
        ctx.addIssue({
          code: 'custom',
          path: ['member_rewards', i, 'season'],
          message: `duplicate season ${r.season}`,
        });
      }
      seasons.add(r.season);
      const car = r.car_code ? CATALOG_BY_CODE.get(r.car_code) : null;
      if (
        r.car_code &&
        (car?.type !== AssetType.CAR_SKIN || car.source !== 'vip')
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['member_rewards', i, 'car_code'],
          message: `${r.car_code} is not a member car in the catalog`,
        });
      }
      const acc = r.accessory_code
        ? CATALOG_BY_CODE.get(r.accessory_code)
        : null;
      if (
        r.accessory_code &&
        (!acc?.type || !ACCESSORY_TYPES.has(acc.type) || !acc.neverSold)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['member_rewards', i, 'accessory_code'],
          message: `${r.accessory_code} is not a never-sold Rims / Exhaust FX / Underglow item`,
        });
      }
    });
  });

export type SubscriptionsConfig = z.infer<typeof subscriptionsSchema>;
export type SubscriptionProductConfig = SubscriptionsConfig['products'][number];
export type MemberRewardConfig = SubscriptionsConfig['member_rewards'][number];

/** Subscriptions overview + Rules #1–2, #6 (signed off). */
export const SUBSCRIPTIONS_DEFAULTS: SubscriptionsConfig = {
  products: [
    {
      kind: 'falcon',
      product_id: 'falcon_vault',
      name: { en: 'Falcon Vault', ar: 'خزنة الصقر' },
      usd: 4.99,
      period: 'week',
      instant_rg: 250,
      daily_rg: 75,
      claims: 6,
      enabled: true,
    },
    {
      kind: 'royal',
      product_id: 'royal_vault',
      name: { en: 'Royal Vault', ar: 'الخزنة الملكية' },
      usd: 14.99,
      period: 'month',
      instant_rg: 750,
      daily_rg: 50,
      claims: 30,
      enabled: true,
    },
    {
      kind: 'vip',
      product_id: 'vip',
      name: { en: "Sultan's VIP Circle", ar: null },
      usd: 9.99,
      period: 'month',
      instant_rg: 0,
      daily_rg: 0,
      claims: 0,
      enabled: true,
    },
  ],
  offer_card: { min_matches: 20, every_days: 7, dismiss_days: 14 },
  // Subscriptions #7 (GDD 2026-11-26; BF15b): a one-month season (the
  // soft-launch Season 1) gives the member car only (placeholder CAR-M01,
  // user 2026-11-25); the accessory rotation starts with Rims in Season 2
  // month 2 (placeholder RIM-M01, Ashish §48 item 2). The Ramadan season car
  // is placeholder CAR-M02 + kit (Subscriptions #21; Ashish BF19 answer 2).
  // Seeds new databases only; a live config changes in admin (dev: BF19 +
  // bf19bMemberCarM02).
  member_rewards: [
    { season: 1, car_code: 'CAR-M01', accessory_code: null },
    { season: 2, car_code: 'CAR-M02', accessory_code: 'RIM-M01' },
  ],
};

/** Any product change is a price change (LEAD approval); the card and member rewards are live-ops. */
export function subscriptionsPriceChange(
  next: SubscriptionsConfig,
  current: SubscriptionsConfig,
): string | null {
  return JSON.stringify(next.products) === JSON.stringify(current.products)
    ? null
    : 'Subscriptions (prices / product ids / vault RG)';
}
