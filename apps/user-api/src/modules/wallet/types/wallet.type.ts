/**
 * Everything the unified ledger records (Handoff D4): RC and RG balances,
 * LXP (player level XP), RXP (rank XP, applied by the rank engine) and BPXP
 * (Battle Pass XP, per pass). Stored in the row's `currency` field.
 */
export enum LedgerAsset {
  RC = 'RC',
  RG = 'RG',
  LXP = 'LXP',
  RXP = 'RXP',
  BPXP = 'BPXP',
}

/** Spendable currencies (a subset of LedgerAsset): what `applyCredit` / `applyDebit` move. */
export const WalletCurrency = {
  RC: LedgerAsset.RC,
  RG: LedgerAsset.RG,
} as const;
export type WalletCurrency =
  (typeof WalletCurrency)[keyof typeof WalletCurrency];

export enum WalletTrxnDirection {
  CREDIT = 'CREDIT',
  DEBIT = 'DEBIT',
}

export enum WalletSource {
  ADMIN = 'admin',
  STORE = 'store',
  AUCTION = 'auction',
  MATCH = 'match',
  /** Legacy; no new rows. */
  REWARD = 'reward',
  IAP = 'iap',
  REFUND = 'refund',
  MISSION = 'mission',
  DAILY_BONUS = 'daily_bonus',
  CLUB_CHALLENGE = 'club_challenge',
  TRAINING = 'training',
  MILESTONE = 'milestone',
  CUP = 'cup',
  RECLAIM = 'reclaim',
  SUBSCRIPTION = 'subscription',
  VAULT = 'vault',
  BUNDLE = 'bundle',
  PROMO = 'promo',
  /**
   * Live Events login calendar RC (M24: Day 1 100 RC, Day 4 150 RC). Not in
   * the Prosperity map until Maulik answers whether the Index applies.
   */
  LIVE_EVENT = 'live_event',
}

/** Anything bought with money. RC from these is a SEV-1 (CU-R1, Handoff D4). */
export const PURCHASE_SOURCES: ReadonlySet<WalletSource> = new Set([
  WalletSource.IAP,
  WalletSource.STORE,
  WalletSource.SUBSCRIPTION,
  WalletSource.VAULT,
  WalletSource.BUNDLE,
  WalletSource.PROMO,
]);

/** RC is earned only (CU-R1): the sources allowed to credit RC. */
export const RC_CREDIT_SOURCES: ReadonlySet<WalletSource> = new Set([
  WalletSource.MATCH,
  WalletSource.MISSION,
  WalletSource.DAILY_BONUS,
  WalletSource.LIVE_EVENT,
  WalletSource.CLUB_CHALLENGE,
  WalletSource.MILESTONE,
  WalletSource.CUP,
  WalletSource.REFUND,
  WalletSource.ADMIN,
]);

/**
 * Fortune (Tycoon #8, ECO-03): lifetime RC earned by playing. RC credits from
 * these sources count; spending never lowers it. Refunds give back RC that was
 * spent and admin corrections are not play, so neither counts. `reward` is the
 * legacy earn source of older rows.
 */
export const FORTUNE_SOURCES: ReadonlySet<WalletSource> = new Set([
  WalletSource.MATCH,
  WalletSource.MISSION,
  WalletSource.DAILY_BONUS,
  WalletSource.LIVE_EVENT,
  WalletSource.CLUB_CHALLENGE,
  WalletSource.MILESTONE,
  WalletSource.CUP,
  WalletSource.REWARD,
]);

/** RG is bought only (CU-R4): packs, vaults, refunds and admin corrections. */
export const RG_CREDIT_SOURCES: ReadonlySet<WalletSource> = new Set([
  WalletSource.IAP,
  WalletSource.VAULT,
  WalletSource.REFUND,
  WalletSource.ADMIN,
]);

/** Ledger source → Prosperity Index source; other sources are never multiplied. */
export const PROSPERITY_SOURCE_BY_WALLET_SOURCE: Readonly<
  Partial<
    Record<
      WalletSource,
      'match' | 'mission' | 'daily_bonus' | 'club_challenge' | 'milestone'
    >
  >
> = {
  [WalletSource.MATCH]: 'match',
  [WalletSource.MISSION]: 'mission',
  [WalletSource.DAILY_BONUS]: 'daily_bonus',
  [WalletSource.CLUB_CHALLENGE]: 'club_challenge',
  [WalletSource.MILESTONE]: 'milestone',
};

export type WalletApplyParams = {
  userId: string;
  currency: WalletCurrency;
  amount: number;
  source: WalletSource;
  referenceType?: string;
  referenceId?: string;
  idempotencyKey?: string;
  meta?: Record<string, unknown>;
};

export type WalletApplyResult = {
  transactionId: string;
  currency: WalletCurrency;
  direction: WalletTrxnDirection;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  idempotentReplay: boolean;
};

export type WalletBalances = {
  totalRc: number;
  totalRg: number;
  totalCoins: number;
  totalTickets: number;
};

export type WalletTransactionListItem = {
  id: string;
  currency: LedgerAsset;
  direction: WalletTrxnDirection;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  source: WalletSource;
  referenceType?: string;
  referenceId?: string;
  meta?: Record<string, unknown>;
  createdAt: Date;
};

/** A grant into the unified ledger (P1 T11). Always idempotent. */
export type LedgerGrantParams = {
  userId: string;
  asset: LedgerAsset;
  /** Base amount: RC before the Prosperity Index, LXP before any boost. */
  amount: number;
  /**
   * RC only: the Income lines that make up `amount` (e.g. match RC from EXP +
   * Base pay). The Prosperity Index is applied to each line separately, each
   * rounded down, so the winnings slip adds up (Tycoon #13). Must sum to
   * `amount`. Without it the whole amount is one line.
   */
  lines?: number[];
  source: WalletSource;
  /** Required: a replay with the same key returns the first row. */
  idempotencyKey: string;
  referenceType?: string;
  referenceId?: string;
  meta?: Record<string, unknown>;
  /** Season the grant counts toward (filled by the season engine, T32). */
  seasonId?: string | null;
  /** BPXP only: the Battle Pass (month) the XP belongs to. */
  passId?: string | null;
  /** LXP boost hook (H-#15): the single highest multiplier, never stacked. */
  multiplier?: number;
  /**
   * RC only (BF73): a correction of an earlier grant. `granted` is the RC to
   * add, already worked out with the Prosperity Index that grant was paid
   * with, so today's index is not applied. `amount` stays the RC before it.
   */
  atIndex?: { index: number; granted: number };
};

export type LedgerCappedGrantParams = Omit<LedgerGrantParams, 'atIndex'> & {
  /** Daily counter name, e.g. `club_rc` or `training_lxp`. */
  capKey: string;
  /** Daily cap in base units, per Riyadh day. */
  cap: number;
};

export type LedgerGrantResult = {
  /** Null when nothing was granted (amount 0 or cap reached). */
  transactionId: string | null;
  asset: LedgerAsset;
  base: number;
  granted: number;
  prosperityIndex: number | null;
  idempotentReplay: boolean;
  /** Per Income line paid (same order as `lines`); set when `lines` was given. */
  linesGranted?: number[];
};

export type LedgerCappedGrantResult = LedgerGrantResult & {
  cap: number;
  /**
   * Units counted toward today's cap after this grant: RC paid, after the
   * Prosperity Index (Drift Club #9, Tycoon #13); LXP in base units.
   */
  today: number;
  /** Units this grant added to the cap counter. */
  counted: number;
  /** The cap cut this grant (it paid less than it would have without the cap). */
  cut: boolean;
  capped: boolean;
};

export type LedgerListItem = {
  id: string;
  asset: LedgerAsset;
  direction: WalletTrxnDirection;
  amount: number;
  base: number | null;
  prosperityIndex: number | null;
  balanceAfter: number | null;
  source: WalletSource;
  referenceType?: string;
  referenceId?: string;
  dayKey: string | null;
  createdAt: Date;
};
