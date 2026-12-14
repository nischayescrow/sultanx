import { InboxMessageType } from './types/inbox.types';

export interface InboxTemplateDef {
  /** Variables the title/body use (besides `text`). */
  vars: readonly string[];
  /** The body is the source's own `{ en, ar }` text. */
  text?: true;
}

/**
 * Templates per type and variant; copy lives in `i18n/{en,ar}/inbox.json`
 * under `<type>.<variant>.title|body`. English is the UI 2 Inbox draft copy
 * (NT-019 from the Notifications Copy sheet); the Copy rows are still open
 * (UIX-296). A type with no entry here cannot be written yet.
 */
export const INBOX_TEMPLATES: Readonly<
  Partial<Record<InboxMessageType, Readonly<Record<string, InboxTemplateDef>>>>
> = {
  [InboxMessageType.RECEIPT]: {
    // M18b / BF12: the IAP writer sends the Currency System #7 receipt
    // variables (pack_name, rg_amount, bonus_rg, price, store, order_id,
    // date, balance_rg). BF49 TC-108: the copy is NT-030's ("Purchase
    // delivered · {item_name} is yours. Receipt {receipt_no}: {price}.") with
    // the pack's own names (pack_name, order_id), so receipts written before
    // it read the same.
    rg_pack: { vars: ['pack_name', 'order_id', 'price'] },
    // M19 NT-030 "Purchase delivered" for a subscription's first term
    // (item_name, receipt_no, price; + store, date, rg_amount for the detail).
    subscription: { vars: ['item_name', 'receipt_no', 'price'] },
    battle_pass_premium: { vars: [] },
    member_car: { vars: ['car_name', 'kit_count'] },
  },
  // NT-039 "Purchase refunded" (Notifications Copy 2026-11-24; written by
  // M18b from Ashish 2026-11-23 #2): an RG pack refunded on the store.
  // `rg_pack_negative` adds the GDD's "If balance < 0" line. The type and
  // variant keys stay as M18b stored them.
  [InboxMessageType.REFUND]: {
    rg_pack: { vars: ['store', 'pack_name', 'rg_amount', 'balance_rg'] },
    rg_pack_negative: {
      vars: ['store', 'pack_name', 'rg_amount', 'balance_rg'],
    },
    // BF15 · NT-039 "VIP refund" variant (Notifications Copy, GDD 2026-11-25):
    // sent instead of variant A when the refunded purchase is a VIP term
    // (Subscriptions #16); CTA "View VIP" (deep link sultanx://store/vip).
    vip: { vars: ['store'] },
  },
  // M19 NT-005 (Notifications Copy): renewal receipt (life) / lapse notice
  // (90 days). `price` rides along for the receipt detail when the store says.
  [InboxMessageType.SUBSCRIPTION_RENEWAL]: {
    vault: { vars: ['sku_name', 'term', 'receipt_no'] },
    vip: { vars: ['sku_name', 'term', 'receipt_no'] },
  },
  [InboxMessageType.SUBSCRIPTION_LAPSE]: {
    default: { vars: ['sku_name', 'end_date', 'lapse_effect'] },
  },
  [InboxMessageType.AUCTION_RESULT]: {
    won: { vars: ['plate_no'] },
  },
  [InboxMessageType.AUCTION_REFUND]: {
    default: { vars: ['plate_no'] },
  },
  [InboxMessageType.TREASURY_STATEMENT]: {
    default: { vars: ['season_no'], text: true },
    // BF61 A2-I3 (Notifications Copy NT-031 title "Treasury Statement"): a
    // disclosed emergency hotfix has no season in its title ("Season 0").
    hotfix: { vars: [], text: true },
  },
  [InboxMessageType.SUPPORT_REPLY]: {
    default: { vars: ['ticket_no'], text: true },
  },
  [InboxMessageType.SEASON_RESULTS]: {
    default: { vars: ['season_no'] },
  },
  // Notifications Copy row 'DATA_EXPORT_READY (Inbox)': Inbox only, no push;
  // the client labels the CTA 'Download'.
  [InboxMessageType.DATA_EXPORT_READY]: {
    default: { vars: ['export_id'] },
  },
  [InboxMessageType.ADMIN_NOTICE]: {
    default: { vars: [], text: true },
    // BF34a NEW-13 (Maulik §101 #1): staff title `{ en, ar }` from ADM-17b
    // (Notifications › templates has `title`); `default` keeps the fixed one.
    titled: { vars: ['title'], text: true },
  },
  // Copy sheet rows.
  [InboxMessageType.SEASON_ENDING]: {
    default: { vars: ['days_left'] },
  },
  // BF29 · NT-026 'Crew weekly' (Notifications Copy, GDD 2026-11-26): Inbox
  // only, Fri 17:00 local; `dp` = the week's top drift points.
  [InboxMessageType.CREW_DIGEST]: {
    default: { vars: ['crew_name', 'dp', 'name'] },
  },
  // BF18 · NT-013 'Your vote won' (Notifications Copy 2026-11-26); `id` = the
  // Re-Drop for the View link (store/drop/{id}).
  [InboxMessageType.REDROP_VOTE]: {
    default: { vars: ['item_name', 'id'] },
  },
  [InboxMessageType.RENTAL_EXPIRING]: {
    default: { vars: ['car_name', 'hours_left'] },
  },
  [InboxMessageType.MEMBER_CAR]: {
    default: { vars: ['car_name', 'kit_count'] },
  },
  [InboxMessageType.EARNED_EDITION]: {
    default: { vars: ['ee_name', 'price_rc'] },
  },
  [InboxMessageType.TOURNAMENT]: {
    registration: { vars: ['cup_name', 'reg_close'] },
    round_open: { vars: ['round_name', 'rival_name', 'round_close'] },
  },
  [InboxMessageType.BP_GRACE]: {
    default: { vars: ['season_no'] },
  },
  // M21 · NT-037 / NT-038 (Notifications Copy, 2026-11-24).
  [InboxMessageType.USERNAME_MODERATED]: {
    default: { vars: ['new_name', 'category'] },
  },
  [InboxMessageType.CREW_NAME_MODERATED]: {
    default: { vars: ['category', 'crew_name'] },
  },
};

export const DEFAULT_TEMPLATE = 'default';

/** BF61 A2-I3: NT-031 variant for a disclosed emergency hotfix. */
export const TREASURY_HOTFIX = 'hotfix';

/**
 * BF61 A2-I3: NT-031 uses the hotfix title (no season) for an emergency
 * change, or when the change falls before Season 1 (no "Season 0").
 */
export function treasuryHotfix(emergency: unknown, seasonNo: unknown): boolean {
  return emergency === true || (typeof seasonNo === 'number' && seasonNo < 1);
}

export function inboxTemplate(
  type: InboxMessageType,
  variant: string,
): InboxTemplateDef | undefined {
  return INBOX_TEMPLATES[type]?.[variant];
}

export const inboxTemplateKey = (
  type: InboxMessageType,
  variant: string,
  part: 'title' | 'body',
) => `inbox.${type}.${variant}.${part}`;
