// Copied from DriftGame backend/src/modules/inbox/types/inbox.types.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
/** Inbox message types (Notifications R17). */
export enum InboxMessageType {
  /** Purchase receipts & deliveries (NT-030, NT-019). */
  RECEIPT = 'receipt',
  /** Subscription renewal (NT-005). */
  SUBSCRIPTION_RENEWAL = 'subscription_renewal',
  /** Subscription lapse (NT-005). */
  SUBSCRIPTION_LAPSE = 'subscription_lapse',
  /** Store refunds. */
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
}

/** R19: receipts and Treasury Statements for the account's life, else 90 days. */
export enum InboxRetention {
  LIFE = 'life',
  DAYS_90 = '90d',
}

/** Notification category (Catalog); System is not a player toggle (R10). */
export enum InboxCategory {
  SYSTEM = 'system',
  ECONOMY = 'economy',
  PROGRESSION = 'progression',
  SOCIAL = 'social',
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
 * ("Kept for the life of your account" on receipts, renewals, auction
 * results/refunds and Treasury; "Kept for 90 days" on the rest).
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
  [InboxMessageType.REFUND]: {
    retention: InboxRetention.LIFE,
    category: InboxCategory.SYSTEM,
    nt: null,
    deeplink: 'sultanx://inbox',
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
    nt: null,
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
};

/** `{ en, ar }` text supplied by the source (support reply, admin notice, statement). */
export interface InboxText {
  en: string;
  ar: string;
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
