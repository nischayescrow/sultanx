import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import {
  CREW_EVENT_SOURCES,
  CREW_SOCIAL_ACTIONS,
  type ServerAnalyticsEvent,
} from '../types/analytics-event.types';

/**
 * M25: server event → GA4 Measurement Protocol event (Analytics GDD Events
 * sheet). One spec per event: an allow-list of params with their type, so a
 * field that is not in the spec (and so never PII by accident) is dropped.
 * Types follow the client's `GameAnalytics` helper: bool → 1/0, an empty
 * string is left out, enums stay latin snake_case.
 */

/** GA4 limits: names ≤ 40 chars, string values ≤ 100 chars, ≤ 25 params. */
export const GA4_MAX_NAME = 40;
export const GA4_MAX_STRING = 100;
export const GA4_MAX_PARAMS = 25;

type ParamType = 'str' | 'int' | 'num' | 'bool' | readonly string[];

export interface Ga4EventSpec {
  params: Readonly<Record<string, ParamType>>;
  /** Enum fields whose value is lower-cased first (`RC` → `rc`). */
  lower?: readonly string[];
  /** Extra string/number fields are allowed (placeholder events only). */
  extras?: boolean;
  /** Input value rewrites per param, applied before the type check. */
  map?: Readonly<Record<string, (value: unknown) => unknown>>;
}

export type Ga4Params = Record<string, string | number>;
export interface Ga4Event {
  name: string;
  params: Ga4Params;
}

/** A value the mapper changed or dropped (counted; never the value itself if it may be PII). */
export interface Ga4MapIssue {
  event: string;
  param: string;
  kind: 'unknown_param' | 'enum_other' | 'bad_type' | 'pii' | 'too_long';
  /** The rejected enum value (enums only; never free text). */
  value?: string;
}

/** EV-004 `currency_earn.source` (no `referral`: Referral is cut, CLAUDE.md). */
export const EV004_SOURCES = [
  'race_income',
  'contracts',
  'daily_bonus',
  'challenge_prizes',
  'tournament_prizes',
  'milestone_rewards',
  // Maulik §64.1: the subscription instant RG and the daily claim (sku = vault).
  'vault_instant',
  'vault_claim',
  'pack',
  'refund',
  'other',
] as const;

/** EV-005 `currency_spend.sink` (`plate_shop`, not the old `plate_lease`). */
export const EV005_SINKS = [
  'car',
  'accessory',
  'earned_edition',
  'plate_shop',
  'rental',
  'bp_premium',
  'bp_catchup',
  'auction_bid',
  'rename_card',
  'other',
] as const;

/**
 * Item categories sent in item events (EV-013 / EV-018): the GDD
 * sub-category slug (Categories sheet, LOCKED: 5 categories, 17
 * sub-categories; GDD example `rims`). Cut types (emote / post-match stamp /
 * companion, GDD 2026-11-13), legacy and non-item types map to `other`.
 */
export const ITEM_CATEGORY_SLUGS: Readonly<Record<string, string>> = {
  // Player Identity
  [AssetType.CHARACTER]: 'character',
  [AssetType.NAME_FRAME]: 'name_frame',
  [AssetType.PHOTO]: 'photo',
  [AssetType.PHOTO_FRAME]: 'photo_frame',
  [AssetType.PLAYER_TITLE]: 'player_title',
  // Car Accessories
  [AssetType.EXHAUST_FX]: 'exhaust_fx',
  [AssetType.NEON_UNDERGLOW]: 'neon_underglow',
  [AssetType.PLATE_DECORATION]: 'number_plate_decoration',
  [AssetType.NUMBER_PLATE_NUMBER]: 'number_plate_number',
  [AssetType.DECAL]: 'decals',
  [AssetType.DRIFT_TRAIL]: 'drift_trail',
  [AssetType.ENGINE_SOUND]: 'engine_sound_pack',
  [AssetType.HORN_SOUND]: 'horn_sound',
  [AssetType.RIM]: 'rims',
  // Car (themed instance)
  [AssetType.CAR_SKIN]: 'car',
  // Stickers
  [AssetType.STICKER]: 'sticker_animated',
};

/** The 17 GDD sub-category slugs (Utility › Rename Card has no asset type). */
export const ANALYTICS_ITEM_CATEGORIES: readonly string[] = [
  ...new Set(Object.values(ITEM_CATEGORY_SLUGS)),
  'rename_card',
];
const ITEM_CATEGORY_ENUM: readonly string[] = [
  ...ANALYTICS_ITEM_CATEGORIES,
  'other',
];

/** An asset type (or an already-slugged value) → its GDD sub-category slug. */
export function itemCategorySlug(type: string | null | undefined): string {
  if (!type) return 'other';
  if (ANALYTICS_ITEM_CATEGORIES.includes(type)) return type;
  return ITEM_CATEGORY_SLUGS[type] ?? 'other';
}

/**
 * Server & Backend #13: the VIP subscription is stored and sent as `vip`;
 * the old `circle` / `circle+royal` / `sultans_circle` are accepted as input
 * aliases for one release (PC-1 renames the stored values in M19).
 */
export const VIP_ALIASES: Readonly<Record<string, string>> = {
  circle: 'vip',
  sultans_circle: 'vip',
  'circle+royal': 'vip+royal',
};

/** EV-006 `pillar` values (`vip`, was `sultans_circle`). */
export const IAP_PILLARS = [
  'rg_pack',
  'falcon_vault',
  'royal_vault',
  'vip',
] as const;

/**
 * User property `sub_status` values (Server & Backend #13), as M19's
 * `subStatusOf` writes them: VIP leads, then the vaults held.
 */
export const SUB_STATUSES = [
  'falcon',
  'royal',
  'both',
  'vip',
  'vip+falcon',
  'vip+royal',
  'vip+both',
  'none',
] as const;

/** EV-007 `subscription_state.state`. */
export const EV007_STATES = [
  'start',
  'renew',
  'cancel',
  'lapse',
  'resub',
] as const;

/** `sub_status` with the old circle aliases mapped to `vip` (unknown → null). */
export function normalizeSubStatus(
  raw: string | null | undefined,
): (typeof SUB_STATUSES)[number] | null {
  if (!raw) return null;
  const v = raw.toLowerCase();
  const out = VIP_ALIASES[v] ?? v;
  return (SUB_STATUSES as readonly string[]).includes(out)
    ? (out as (typeof SUB_STATUSES)[number])
    : null;
}

const CURRENCY = ['rc', 'rg'] as const;

/** One spec per server event (Analytics GDD Events sheet + documented server extras). */
export const GA4_EVENT_SPECS: Readonly<
  Partial<Record<ServerAnalyticsEvent['name'], Ga4EventSpec>>
> = {
  // EV-006
  iap_purchase: {
    params: {
      sku: 'str',
      pillar: IAP_PILLARS,
      usd: 'num',
      rg_granted: 'int',
      is_first: 'bool',
      store: 'str',
    },
    lower: ['pillar'],
    map: { pillar: (v) => (typeof v === 'string' ? (VIP_ALIASES[v] ?? v) : v) },
  },
  // EV-007
  subscription_state: {
    params: {
      sku: 'str',
      state: EV007_STATES,
      cycle_n: 'int',
      co_hold: 'bool',
    },
    lower: ['state'],
  },
  // EV-008
  vault_claim: {
    params: { sku: 'str', rg: 'int', streak_days: 'int', banked: 'bool' },
  },
  // EV-039 (AB Testing › Architecture: once per user per experiment, at the
  // experiment's exposure point)
  experiment_exposure: {
    params: { exp_id: 'str', variant: 'str', exposure_n: 'int' },
  },
  // EV-004
  currency_earn: {
    params: {
      currency: CURRENCY,
      source: EV004_SOURCES,
      amount: 'int',
      balance_after: 'int',
      mode: 'str',
      ref_id: 'str',
      sku: 'str',
    },
    lower: ['currency'],
  },
  // EV-005 (+ Discount Engine OI 2 deal fields)
  currency_spend: {
    params: {
      currency: CURRENCY,
      sink: EV005_SINKS,
      item_id: 'str',
      rarity: 'str',
      amount: 'int',
      balance_after: 'int',
      deal_id: 'str',
      instrument: 'str',
      discount_pct: 'int',
    },
    lower: ['currency'],
  },
  // EV-009 (+ pass_id)
  bp_event: {
    params: {
      action: [
        'tier_up',
        'premium_buy',
        'catchup_buy',
        'grace_buy',
        'complete',
        'auto_claim',
      ],
      pass_id: 'str',
      tier: 'int',
      rg_spent: 'int',
      pack: 'str',
    },
  },
  // EV-020 (server side: challenge_win; + position, room_type)
  club_activity: {
    params: {
      action: ['join', 'leave', 'challenge_start', 'challenge_win'],
      challenge_id: 'str',
      zone: 'str',
      rc: 'int',
      session_s: 'int',
      position: 'int',
      room_type: 'str',
    },
  },
  // EV-011 (lxp_boost / rental: documented open values)
  daily_bonus_claim: {
    params: {
      day_index: 'int',
      reward_type: ['rc', 'cosmetic', 'lxp_boost', 'rental'],
      rc: 'int',
    },
  },
  // Analytics › Alerts "RC faucet spike"
  rc_daily_alert: {
    params: {
      day_key: 'str',
      rc_today: 'int',
      threshold: 'int',
      source: 'str',
    },
  },
  // EV-023
  achievement_unlock: {
    params: { ach_id: 'str', tier: 'int', title_id: 'str' },
  },
  // EV-010 (event cadence: open item X.4.9)
  mission_event: {
    params: {
      action: ['assigned', 'completed'],
      mission_id: 'str',
      cadence: ['daily', 'weekly', 'event'],
      difficulty: ['e', 'm', 'h'],
      rc: 'int',
    },
  },
  // EV-022
  level_up: { params: { level: 'int', lxp_total: 'int' } },
  // EV-025 (server side: the crew actions; the client keeps profile_view, sticker_send)
  social_event: {
    params: {
      action: CREW_SOCIAL_ACTIONS,
      target: 'str',
      crew_id: 'str',
      source: CREW_EVENT_SOURCES,
    },
  },
  // EV-002 (server-settled values; the client adds the device-only params)
  match_end: {
    params: {
      mode: 'str',
      room_type: ['matchmaking', 'custom', 'solo'],
      result: 'str',
      position: 'int',
      drift_pts: 'int',
      longest_drift_s: 'int',
      peak_speed_kmh: 'int',
      rank_xp_delta: 'int',
      rc_earned: 'int',
      duration_s: 'int',
      streak: 'int',
      first_of_day: 'bool',
    },
  },
  // EV-017
  car_acquired: {
    params: {
      car_model: 'str',
      car_theme: 'str',
      rarity: 'str',
      source: ['buy', 'bp', 'member_car', 'earned_edition', 'reward'],
      kit_items: 'int',
      rc_price: 'int',
      rg_price: 'int',
    },
  },
  // EV-028
  drop_event: {
    params: {
      action: ['golive', 'view', 'first_sale'],
      drop_id: 'str',
      items: 'int',
    },
  },
  // EV-013
  item_view: {
    params: {
      item_id: 'str',
      category: ITEM_CATEGORY_ENUM,
      rarity: 'str',
      price: 'int',
      currency: CURRENCY,
      surface: 'str',
      pedestal: 'bool',
    },
    lower: ['currency'],
    map: {
      category: (v) => (typeof v === 'string' ? itemCategorySlug(v) : v),
    },
  },
  // EV-014
  wishlist_add: {
    params: {
      item_id: 'str',
      action: ['add', 'remove'],
      price: 'int',
      eta_days: 'int',
    },
  },
  // EV-015
  test_drive: {
    params: {
      action: ['start', 'end'],
      car_model: 'str',
      car_theme: 'str',
      duration_s: 'int',
      completed: 'bool',
    },
  },
  // EV-016 (+ grant, kind)
  rental_event: {
    params: {
      action: ['grant', 'start', 'expire', 'convert', 'nudge_3rd'],
      car_model: 'str',
      days: 'int',
      rg: 'int',
      rental_n: 'int',
      kind: ['daily', 'paid'],
    },
  },
  // EV-030
  redrop_vote: { params: { item_id: 'str', votes_total: 'int' } },
  // EV-031
  reminder_set: {
    params: {
      target: ['dropday', 'auction'],
      target_id: 'str',
      action: ['set', 'clear'],
    },
  },
  // Placeholder (M24; open item X.4.9)
  live_event: {
    params: {
      action: ['calendar_claim', 'mission_complete', 'set_buy'],
      event_id: 'str',
      template: 'str',
    },
    extras: true,
  },
};

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const NAME_OK = /^[a-z][a-z0-9_]{0,39}$/;
/** Keys never sent, even for an event without a spec (No PII, Rules #23). */
const PII_KEYS =
  /(^|_)(email|e_mail|phone|mobile|username|user_name|display_name|first_name|last_name|full_name|name|ip|ip_address|device_id|idfa|gaid|adid|android_id|token|secret|password)$/;

function asString(
  event: string,
  key: string,
  raw: unknown,
  issues: Ga4MapIssue[],
): string | undefined {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    issues.push({ event, param: key, kind: 'bad_type' });
    return undefined;
  }
  const s = String(raw);
  if (s === '') return undefined;
  if (EMAIL.test(s)) {
    issues.push({ event, param: key, kind: 'pii' });
    return undefined;
  }
  if (s.length > GA4_MAX_STRING) {
    issues.push({ event, param: key, kind: 'too_long' });
    return s.slice(0, GA4_MAX_STRING);
  }
  return s;
}

function convert(
  event: string,
  key: string,
  type: ParamType,
  raw: unknown,
  issues: Ga4MapIssue[],
): string | number | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (type === 'bool') {
    if (typeof raw !== 'boolean') {
      issues.push({ event, param: key, kind: 'bad_type' });
      return undefined;
    }
    return raw ? 1 : 0;
  }
  if (type === 'int' || type === 'num') {
    const n = typeof raw === 'number' ? raw : Number.NaN;
    if (!Number.isFinite(n)) {
      issues.push({ event, param: key, kind: 'bad_type' });
      return undefined;
    }
    return type === 'int' ? Math.round(n) : n;
  }
  const s = asString(event, key, raw, issues);
  if (s === undefined || type === 'str') return s;
  if (type.includes(s)) return s;
  issues.push({ event, param: key, kind: 'enum_other', value: s });
  return 'other';
}

/**
 * Maps one server event to its GA4 event. Unknown events (added by another
 * module before a spec exists) still go out with their primitive params,
 * minus PII-looking keys and values, and are reported as `unknown_param`.
 */
export function toGa4Event(
  event: ServerAnalyticsEvent,
  issues: Ga4MapIssue[] = [],
): Ga4Event | null {
  const name = String(event.name);
  if (!NAME_OK.test(name)) return null;
  const spec = GA4_EVENT_SPECS[event.name];
  const raw = (event.params ?? {}) as Record<string, unknown>;
  const params: Ga4Params = {};

  for (const [key, value] of Object.entries(raw)) {
    if (Object.keys(params).length >= GA4_MAX_PARAMS) break;
    const type = spec?.params[key];
    if (type) {
      const lowered =
        spec?.lower?.includes(key) && typeof value === 'string'
          ? value.toLowerCase()
          : value;
      const mapped = spec?.map?.[key] ? spec.map[key](lowered) : lowered;
      const v = convert(name, key, type, mapped, issues);
      if (v !== undefined) params[key] = v;
      continue;
    }
    if (spec && !spec.extras) {
      issues.push({ event: name, param: key, kind: 'unknown_param' });
      continue;
    }
    if (!spec) issues.push({ event: name, param: key, kind: 'unknown_param' });
    if (!NAME_OK.test(key) || PII_KEYS.test(key)) {
      issues.push({ event: name, param: key, kind: 'pii' });
      continue;
    }
    const t: ParamType =
      typeof value === 'boolean'
        ? 'bool'
        : typeof value === 'number'
          ? 'num'
          : 'str';
    const v = convert(name, key, t, value, issues);
    if (v !== undefined) params[key] = v;
  }
  return { name, params };
}
