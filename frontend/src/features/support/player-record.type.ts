/**
 * BF34a #10 + NEW-9 · ADM-17a / ADM-17b Player record (game `/support/admin/players`), and the
 * NEW-11 Unblock answer. Shapes mirror DriftGame `player-record/types` and `suspension.service`.
 */
import type { SuspensionView } from "./support.type";

export type SignInMethod = "google" | "apple" | "guest";
export type AccountStatus = "active" | "blocked" | null;
export type LedgerAsset = "RC" | "RG" | "LXP" | "RXP" | "BPXP";

/** ADM-17a row (`GET /admin/support/players/summary?ids=`). */
export type PlayerSummaryRow = {
  player_id: string;
  username: string | null;
  account_status: AccountStatus;
  created_at: string | null;
  sign_in: SignInMethod[];
  last_seen_at: string | null;
  app_version: string | null;
};

export type LedgerRow = {
  id: string;
  asset: LedgerAsset;
  direction: "CREDIT" | "DEBIT";
  amount: number;
  base: number | null;
  prosperityIndex: number | null;
  balanceAfter: number | null;
  source: string;
  referenceType?: string;
  referenceId?: string;
  dayKey: string | null;
  createdAt: string;
};

/** ADM-17b record (`GET /admin/support/players/:playerId/record`). */
export type PlayerRecord = {
  player: {
    player_id: string;
    username: string | null;
    account_status: AccountStatus;
    banned_at: string | null;
    is_test_account: boolean;
    created_at: string | null;
    platform: "android" | "ios" | null;
  };
  sign_in: { methods: SignInMethod[] };
  activity: {
    last_seen_at: string | null;
    app_version: string | null;
    app_platform: string | null;
    app_version_seen_at: string | null;
    missing: ("last_seen" | "app_version")[];
  };
  wallet: {
    balances: { rc: number; rg: number };
    fortune: number;
    ledger: { data: LedgerRow[]; next_cursor: string | null };
  };
  refunds: {
    window_days: number;
    rg_refunds: number;
    review: {
      state: string;
      reason: string;
      refunds_90d: number;
      flagged_at: string | null;
      last_refund_at: string | null;
    } | null;
  };
  name_history: { name: string; changed_at: string | null; kind: string | null }[];
  rename_cards: number;
  subscriptions: {
    kind: string;
    product_id: string;
    state: string;
    started_at: string | null;
    expires_at: string | null;
    auto_renewing: boolean | null;
  }[];
  reports: {
    open_cases: number;
    recent: { case_id: string; reason: string; status: string; reports: number; latest_at: string }[];
  };
  /** NEW-9: the Captain's own choice, read only. */
  privacy: { appear_in_viewer_lists: boolean; source: "captain" | "config_default" };
};

/** NEW-11 Unblock answer. */
export type UnblockResult = {
  player_id: string;
  account_status: "active" | "blocked";
  suspension: SuspensionView | null;
  legacy_ban_cleared: boolean;
};

/** ADM-21b Purchase panel (BF34a #13): the ticket order's state and the store support link. */
export type TicketPurchase = {
  order_id: string | null;
  lookup: "found" | "not_found" | "none";
  kind: "rg_pack" | "subscription" | null;
  state: string | null;
  product_id: string | null;
  rg: number | null;
  purchased_at: string | null;
  refunded_at: string | null;
  store_support_url: string | null;
};

export const SIGN_IN_LABELS: Record<SignInMethod, string> = {
  google: "Google",
  apple: "Apple",
  guest: "Guest",
};

export const signInText = (methods: SignInMethod[] | undefined): string =>
  methods && methods.length ? methods.map((m) => SIGN_IN_LABELS[m] ?? m).join(" · ") : "—";

/** Signed change, as the ledger shows it ("+28" / "-150"). */
export const ledgerChange = (row: LedgerRow): string =>
  `${row.direction === "DEBIT" ? "-" : "+"}${row.amount.toLocaleString()}`;

/** ADM-17a / ADM-17b copy (board ADM-Players-Master; English only in Phase 1, keyed here). */
export const RECORD_COPY = {
  crumb: "Players · Player lookup",
  title: "Player lookup",
  sub: "Search by Player ID or Username. Old Usernames stay reserved to their player.",
  searchLabel: "Player ID or Username",
  search: "Search",
  footnote: "The lookup and the player record are inferred from Customer Support and Anti-Cheat; no GDD spec yet.",
  cols: {
    playerId: "Player ID",
    username: "Username",
    signIn: "Sign-in",
    created: "Created",
    lastSeen: "Last seen",
    app: "App",
    status: "Status",
    open: "Open",
  },
  noName: "(no name)",
  back: "Back to results",
  status: { active: "Active", blocked: "Blocked" },
  tabs: {
    overview: "Overview",
    wallet: "Wallet",
    inventory: "Inventory",
    matches: "Matches",
    reports: "Reports and flags",
    history: "Captain's history",
  },
  /**
   * Ashish rows 20–21: this Captain's moderation decisions plus the ADM-17b
   * Inbox notices sent to them (title, sent by, time, reason). The game picks
   * the rows; Support gets no wider audit access.
   */
  history: {
    title: "Captain's history",
    hint: "Reports, moderation decisions and Inbox notices · newest first",
    time: "Time",
    what: "What",
    by: "Sent / done by",
    reason: "Reason",
    notice: "Inbox notice",
    noReason: "—",
    more: "Load more",
  },
  kpi: {
    rc: { label: "Royal Coins", sub: "Earned only" },
    rg: { label: "Royal Gold", sub: "Bought only · can go below 0 after a refund" },
    fortune: { label: "Fortune", sub: "Lifetime RC earned" },
    level: { label: "Level · Rank", sub: "Current season" },
  },
  ledger: {
    latest: "Ledger · latest",
    title: "Ledger",
    hint: "Append-only",
    time: "Time",
    asset: "Asset",
    source: "Source",
    change: "Change",
    balance: "Balance",
    all: "All",
    more: "Load more",
    empty: "No ledger rows.",
  },
  matches: { recent: "Recent matches", hint: "Last 50 kept" },
  account: {
    title: "Account",
    signIn: "Sign-in",
    names: "Name history",
    cards: "Rename Cards",
    subs: "Subscriptions",
    viewers: "Profile viewers",
    viewersShown: "Shown",
    viewersHidden: "Hidden",
  },
  moderation: {
    title: "Moderation",
    reports: "Open reports",
    flags: "Anti-cheat flags",
    suspensions: "Suspensions",
    refunds: (days: number) => `RG refunds · ${days} days`,
    notFlagged: "not flagged",
    none: "None",
    recentCases: "Recent report cases",
  },
  rgRefundNote:
    "RG refund: the RG is removed even if spent, so the balance can go below 0. Below 0, RG spending is blocked and the next RG purchase fills the gap first. Items already bought stay. 2+ refunds in 90 days flags the account for human review.",
  recordError: "Player record not available",
  rename: {
    button: "Grant Rename Card",
    title: "Grant Rename Card",
    help: "One Rename Card per grant, as compensation (Customer Support #9: support's only grant). The reason is kept in the audit log.",
    confirm: "Grant",
    granted: "Rename Card granted",
    already: "Already granted for this click",
  },
  unblock: {
    title: "Unblock player",
    help: "Unblock lifts a ban (a suspension with no end date) or a legacy block, with a reason kept in the audit log. A suspension with an end date ends on its date or by Reverse on the player's appeal (Ban Appeals).",
    confirm: "Unblock",
    done: "Captain unblocked",
    stillBlocked: "The account is still blocked.",
    timed: "This suspension has an end date: it ends on its date or by Reverse on the player's appeal (Ban Appeals).",
  },
};

/**
 * Customer Support #22 (Maulik §114 #2, §117): the only Captain's history row types: reports, name removals,
 * suspensions, appeal decisions, anti-cheat actions (suspension, release, void, reclaim), Block / Unblock and
 * Inbox notices.
 */
export const CAPTAIN_HISTORY_DECISION_LABEL = {
  report_dismissed: "Report dismissed",
  name_removed: "Name removed",
  suspended: "Suspended",
  appeal_decided: "Appeal decided",
  anti_cheat_suspended: "Anti-cheat suspension",
  anti_cheat_released: "Anti-cheat release",
  anti_cheat_voided: "Anti-cheat match void",
  anti_cheat_reclaimed: "Anti-cheat reclaim",
  blocked: "Blocked",
  unblocked: "Unblocked",
  inbox_notice: "Inbox notice",
  // SX-73 · Customer Support #22: a report case filed about this Captain.
  reported: "Reported",
} as const;
export type CaptainHistoryDecision = keyof typeof CAPTAIN_HISTORY_DECISION_LABEL;

/** Chip text of a moderation row: its type, else the module (also for a type this admin does not know yet). */
export const captainHistoryLabel = (row: { decision?: string | null; module: string }): string =>
  row.decision && Object.hasOwn(CAPTAIN_HISTORY_DECISION_LABEL, row.decision)
    ? CAPTAIN_HISTORY_DECISION_LABEL[row.decision as CaptainHistoryDecision]
    : row.module;

/**
 * §117 RC text of an anti-cheat row, or null. The game's `amount_rc` is the match's running total
 * (`rc_taken` of the flag, not this action's share), so it reads "so far"; the owed amount comes from
 * the row's `after.reclaim.rc_owed` when present, so a 0 shows the Captain had already spent it.
 */
/** SX-75: "Inbox: Match not counted (NT-040)" when the void told the Captain, else null. */
export const voidNoticeText = (row: { after: unknown }): string | null =>
  (row.after as { inbox_notice?: unknown } | null)?.inbox_notice === "NT-040"
    ? "Inbox: Match not counted (NT-040)"
    : null;

export const reclaimText = (row: { amount_rc?: number | null; after: unknown }): string | null => {
  const taken = row.amount_rc;
  if (taken == null) return null;
  const owed = (row.after as { reclaim?: { rc_owed?: unknown } | null } | null)?.reclaim?.rc_owed;
  if (typeof owed !== "number") return `${taken} RC reclaimed for this match so far`;
  const short = Math.max(0, owed - taken);
  return `${taken} of ${owed} RC reclaimed for this match so far${short > 0 ? ` (${short} RC already spent)` : ""}`;
};

/**
 * Ashish rows 20–21 · one "Captain's history" row (game `CaptainHistoryRow`):
 * a moderation decision, or an ADM-17b Inbox notice sent to this Captain
 * (title only, never the text or other recipients).
 */
export type CaptainHistoryRow = {
  id: string;
  /** SX-73: "report" = a report case about this Captain (title = reason, reason = count · state). */
  kind: "moderation" | "inbox_notice" | "report";
  /** Maulik §114 #2 (Customer Support #22): the row type; the game sends only these. */
  decision?: CaptainHistoryDecision;
  at: string;
  module: string;
  actor_id: string | null;
  /** Maulik §112 #3: staff name (first + last from ADM-47, else the username); null if unknown. */
  actor_name?: string | null;
  role: string;
  route: string | null;
  method: string | null;
  outcome: string;
  reason: string | null;
  title: string | null;
  /** §117: the match of an anti-cheat action (null otherwise). */
  match_id?: string | null;
  /** §117: RC taken back by an anti-cheat reclaim (null otherwise). */
  amount_rc?: number | null;
  /**
   * BF69: LXP, RXP and EXP taken back with the voided match (the flag's total so far). `amount_rxp` below 0 =
   * RXP given back (the match had cost RXP). Absent or null on rows before BF69.
   */
  amount_lxp?: number | null;
  amount_rxp?: number | null;
  amount_exp?: number | null;
  /** Game audit payloads (moderation rows; null on Inbox notices). */
  before: unknown;
  after: unknown;
};
