/** Inbox message types (Notifications R17). */
export enum InboxMessageType {
  /** Purchase receipts & deliveries (NT-030, NT-019). */
  RECEIPT = 'receipt',
  /** Subscription renewal (NT-005). */
  SUBSCRIPTION_RENEWAL = 'subscription_renewal',
  /** Subscription lapse (NT-005). */
  SUBSCRIPTION_LAPSE = 'subscription_lapse',
  /** Store refund of an RG pack (NT-039). */
  REFUND = 'refund',
  /** Auction won (NT-018). */
  AUCTION_RESULT = 'auction_result',
  /** Losing-bid refund receipt (NT-018). */
  AUCTION_REFUND = 'auction_refund',
  /** Season-boundary Prosperity Index statement (NT-031). */
  TREASURY_STATEMENT = 'treasury_statement',
  /** Support ticket reply (NT-029). */
  SUPPORT_REPLY = 'support_reply',
  SEASON_RESULTS = 'season_results',
  DATA_EXPORT_READY = 'data_export_ready',
  /** Admin and compensation notices (claimable attachments are Inbox v2, R20). */
  ADMIN_NOTICE = 'admin_notice',
  // Also in the Inbox (Ashish 2026-10-22, O2; Notifications R17 to follow).
  /** Season ending: rank reset T-7d / T-24h (NT-008). */
  SEASON_ENDING = 'season_ending',
  /** Archive re-drop vote result (NT-013). */
  REDROP_VOTE = 'redrop_vote',
  /** Rental expiring: keep your build (NT-015). */
  RENTAL_EXPIRING = 'rental_expiring',
  /** VIP member car delivered (NT-019; life of the account, R19). */
  MEMBER_CAR = 'member_car',
  /** Earned Edition release (NT-022). */
  EARNED_EDITION = 'earned_edition',
  /** Weekly crew digest (NT-026, Inbox only). */
  CREW_DIGEST = 'crew_digest',
  /** Cup registration open / bracket round open (NT-027). */
  TOURNAMENT = 'tournament',
  /** Battle Pass grace week open (NT-028). */
  BP_GRACE = 'bp_grace',
  /** M21: Username changed by moderation (NT-037). */
  USERNAME_MODERATED = 'username_moderated',
  /** M21: Crew name changed by moderation, to the Leader only (NT-038). */
  CREW_NAME_MODERATED = 'crew_name_moderated',
  /** BF73: a match that was paid is voided, to its Captain (NT-040). */
  MATCH_VOIDED = 'match_voided',
  /** BF73: a late void made the other Drift Duel Captain the winner (NT-041). */
  MATCH_CORRECTED = 'match_corrected',
  /** BF71: a level's item that came later than the level-up (NT-042). */
  LEVEL_REWARD = 'level_reward',
}

/** R19: receipts and Treasury Statements for the account's life, else 90 days. */
export enum InboxRetention {
  LIFE = 'life',
  DAYS_90 = '90d',
}

/**
 * Notification category (Catalog; same ids as the 6 push categories). The
 * Inbox ignores the toggles: System messages always arrive (R10).
 */
export enum InboxCategory {
  SYSTEM = 'system',
  ECONOMY = 'economy',
  PROGRESSION = 'progression',
  LIVEOPS = 'liveops',
  SOCIAL = 'social',
  MONETIZATION = 'monetization',
}

export const INBOX_RETENTION_DAYS = 90;

export interface InboxTypeDef {
  retention: InboxRetention;
  category: InboxCategory;
  /** Catalog entry, when there is one. */
  nt: string | null;
  /** Deep link when the writer gives none (Architecture deep link router). */
  deeplink: string | null;
}

/**
 * Per-type rules. Retention follows R19 and the UI 2 Inbox detail pane
 * ("Kept for the life of your account" on receipts, renewals, refunds,
 * auction results/refunds, member cars and Treasury, and on the two late-void
 * messages by the Triggers sheet; "Kept for 90 days" on the rest). `nt` links the row to its catalog type (SEASON_RESULTS →
 * NT-034; REFUND → NT-039 since BF12, NT-018 on rows written before).
 */
export const INBOX_TYPES: Readonly<Record<InboxMessageType, InboxTypeDef>> = {
  [InboxMessageType.RECEIPT]: {
    retention: InboxRetention.LIFE,
    category: InboxCategory.SYSTEM,
    nt: 'NT-030',
    deeplink: 'sultanx://inbox',
  },
  [InboxMessageType.SUBSCRIPTION_RENEWAL]: {
    retention: InboxRetention.LIFE,
    category: InboxCategory.SYSTEM,
    nt: 'NT-005',
    deeplink: 'sultanx://house/subscriptions',
  },
  [InboxMessageType.SUBSCRIPTION_LAPSE]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.SYSTEM,
    nt: 'NT-005',
    deeplink: 'sultanx://house/subscriptions',
  },
  // BF12 · NT-039 "Purchase refunded" (Notifications Catalog / Triggers /
  // Copy, GDD 2026-11-25): System, Inbox only, transactional, kept for the
  // life of the account (it moves RG, R19); CTA "View balance" → the
  // Catalog's deep link `store/rg`.
  [InboxMessageType.REFUND]: {
    retention: InboxRetention.LIFE,
    category: InboxCategory.SYSTEM,
    nt: 'NT-039',
    deeplink: 'sultanx://store/rg',
  },
  [InboxMessageType.AUCTION_RESULT]: {
    retention: InboxRetention.LIFE,
    category: InboxCategory.SOCIAL,
    nt: 'NT-018',
    deeplink: null,
  },
  [InboxMessageType.AUCTION_REFUND]: {
    retention: InboxRetention.LIFE,
    category: InboxCategory.SOCIAL,
    nt: 'NT-018',
    deeplink: null,
  },
  [InboxMessageType.TREASURY_STATEMENT]: {
    retention: InboxRetention.LIFE,
    category: InboxCategory.ECONOMY,
    nt: 'NT-031',
    deeplink: 'sultanx://inbox/treasury',
  },
  [InboxMessageType.SUPPORT_REPLY]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.SYSTEM,
    nt: 'NT-029',
    deeplink: null,
  },
  [InboxMessageType.SEASON_RESULTS]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.PROGRESSION,
    nt: 'NT-034',
    deeplink: 'sultanx://rank',
  },
  [InboxMessageType.DATA_EXPORT_READY]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.SYSTEM,
    nt: null,
    deeplink: null,
  },
  [InboxMessageType.ADMIN_NOTICE]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.SYSTEM,
    nt: null,
    deeplink: null,
  },
  [InboxMessageType.SEASON_ENDING]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.PROGRESSION,
    nt: 'NT-008',
    deeplink: 'sultanx://rank',
  },
  [InboxMessageType.REDROP_VOTE]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.LIVEOPS,
    nt: 'NT-013',
    deeplink: null,
  },
  [InboxMessageType.RENTAL_EXPIRING]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.MONETIZATION,
    nt: 'NT-015',
    deeplink: null,
  },
  [InboxMessageType.MEMBER_CAR]: {
    retention: InboxRetention.LIFE,
    category: InboxCategory.MONETIZATION,
    nt: 'NT-019',
    deeplink: null,
  },
  [InboxMessageType.EARNED_EDITION]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.LIVEOPS,
    nt: 'NT-022',
    deeplink: null,
  },
  [InboxMessageType.CREW_DIGEST]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.SOCIAL,
    nt: 'NT-026',
    deeplink: 'sultanx://crew',
  },
  [InboxMessageType.TOURNAMENT]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.LIVEOPS,
    nt: 'NT-027',
    deeplink: null,
  },
  [InboxMessageType.BP_GRACE]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.MONETIZATION,
    nt: 'NT-028',
    deeplink: 'sultanx://battle_pass/grace',
  },
  // NT-037 / NT-038 (Notifications Catalog, 2026-11-24): System, Inbox 90
  // days, the Garage Rename tab / Crew › Settings.
  [InboxMessageType.USERNAME_MODERATED]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.SYSTEM,
    nt: 'NT-037',
    deeplink: 'sultanx://garage/rename',
  },
  [InboxMessageType.CREW_NAME_MODERATED]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.SYSTEM,
    nt: 'NT-038',
    deeplink: 'sultanx://crew/settings',
  },
  // BF73 · NT-040 / NT-041 (Notifications Catalog / Triggers, Anti-Cheat #12,
  // Rank Algorithm #29): System, Inbox only, transactional, kept for the life
  // of the account.
  [InboxMessageType.MATCH_VOIDED]: {
    retention: InboxRetention.LIFE,
    category: InboxCategory.SYSTEM,
    nt: 'NT-040',
    deeplink: 'sultanx://inbox',
  },
  [InboxMessageType.MATCH_CORRECTED]: {
    retention: InboxRetention.LIFE,
    category: InboxCategory.SYSTEM,
    nt: 'NT-041',
    deeplink: 'sultanx://inbox',
  },
  // BF71 · NT-042 "Level reward arrived" (Notifications Catalog / Triggers):
  // Progression, Inbox only, 90 days; CTA "Open Garage".
  [InboxMessageType.LEVEL_REWARD]: {
    retention: InboxRetention.DAYS_90,
    category: InboxCategory.PROGRESSION,
    nt: 'NT-042',
    deeplink: 'sultanx://garage',
  },
};

/**
 * `{ en, ar }` text supplied by the source (support reply, admin notice,
 * statement). `ar` is optional until Phase 2 (admin decision 2026-10-22);
 * Arabic readers see English until it is filled.
 */
export interface InboxText {
  en: string;
  ar: string | null;
}

/** Template variable: ids and display strings only (Compliance: no sensitive data). */
export type InboxVar = string | number | boolean | null | InboxText;

export interface InboxWriteInput {
  userId: string;
  type: InboxMessageType;
  /**
   * Id of the source event (purchase token, ticket reply id, season id...).
   * One message per (user, type, source_ref): retries write nothing new.
   */
  sourceRef: string;
  /** Template variant, e.g. receipt `rg_pack`; must have a template. */
  template?: string;
  vars?: Record<string, InboxVar>;
  /** Body text from the source; required by templates that use `{text}`. */
  text?: InboxText;
  /** `sultanx://` route; defaults per type. */
  deeplink?: string | null;
}

/** One message as the client gets it (title/body in the user's language). */
export interface InboxMessageView {
  id: string;
  type: InboxMessageType;
  category: InboxCategory;
  nt: string | null;
  title: string;
  body: string;
  vars: Record<string, InboxVar>;
  deeplink: string | null;
  read: boolean;
  retention: InboxRetention;
  created_at: string;
  expires_at: string | null;
}

/** Socket event carrying the unread count (LOB-01 mail badge). */
export const INBOX_UNREAD_EVENT = 'inbox:unread';
