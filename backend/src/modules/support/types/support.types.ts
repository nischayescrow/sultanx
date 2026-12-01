import { ReportReason } from '@/modules/player-report/schemas/player-report.schema';

/**
 * Customer Support rule 17 (2026-11-18): the reason category of a ban made
 * without one (an older admin block, or any path that skipped the reason).
 * APP-12 shows it as a permanent ban for "Terms of Service violation".
 */
export const NO_CASE_BAN_REASON = 'other' as const;

/** A suspension's reason category: a report reason, or `other` (rule 17). */
export type SuspensionReason = ReportReason | typeof NO_CASE_BAN_REASON;

/** Every stored suspension reason (the schema enum). */
export const SUSPENSION_REASONS: readonly SuspensionReason[] = [
  ...Object.values(ReportReason),
  NO_CASE_BAN_REASON,
];

/** Customer Support rule 3: the six FAQ topics, also the ticket categories. */
export enum TicketCategory {
  ACCOUNT = 'account',
  PURCHASES = 'purchases',
  GAMEPLAY = 'gameplay',
  PROGRESSION = 'progression',
  BANS_REPORTS = 'bans_reports',
  TECHNICAL = 'technical',
}

/** Customer Support rule 6. */
export enum TicketStatus {
  OPEN = 'open',
  IN_REVIEW = 'in_review',
  RESOLVED = 'resolved',
}

/**
 * Where the ticket was sent from: SET-16c Contact (also FAQ "No"), the
 * contextual Report a Problem popups (rule 2: SET-18 match, SET-18b purchase,
 * SET-18c suspension screen) and SET-17 Appeal (rule 12).
 */
export enum TicketSource {
  HELP = 'help',
  REPORT_MATCH = 'report_match',
  REPORT_PURCHASE = 'report_purchase',
  REPORT_SUSPENDED = 'report_suspended',
  APPEAL = 'appeal',
}

/** ADM-21a SLA labels (rule 7): 24 h payment and VIP, 48 h otherwise. */
export enum TicketSla {
  PAYMENT = 'payment',
  /** Sultan's VIP Circle (stored as `vip`, Server & Backend #13; was `circle`). */
  VIP = 'vip',
  STANDARD = 'standard',
  BAN_APPEAL = 'ban_appeal',
}

/** Server & Backend #13: the old `circle` label is read as `vip` for one release. */
export const TICKET_SLA_ALIASES: Readonly<Record<string, TicketSla>> = {
  circle: TicketSla.VIP,
  sultans_circle: TicketSla.VIP,
};

/** A stored / sent SLA label with the old VIP values read as `vip`. */
export function normalizeTicketSla(value: string): TicketSla | null {
  if (TICKET_SLA_ALIASES[value]) return TICKET_SLA_ALIASES[value];
  return (Object.values(TicketSla) as string[]).includes(value)
    ? (value as TicketSla)
    : null;
}

export enum TicketAuthor {
  PLAYER = 'player',
  SUPPORT = 'support',
}

/** Customer Support rule 14: an appeal is upheld or reversed. */
export enum AppealDecision {
  UPHOLD = 'uphold',
  REVERSE = 'reverse',
}

export enum SuspensionStatus {
  ACTIVE = 'active',
  /** A temporary suspension ran its length. */
  ENDED = 'ended',
  /** Reversed on appeal (rule 14). */
  REVERSED = 'reversed',
}

export enum AttachmentKind {
  SCREENSHOT = 'screenshot',
  LOG = 'log',
}

/** Auto-attached on every ticket (rule 5); the account comes from the session. */
export type TicketDevice = {
  device: string;
  os: string;
  app_version: string;
};

/** SET-18 / 18b context the popup shows; the client's own words, not checked. */
export type TicketContext = {
  match_id: string | null;
  order_id: string | null;
  item: string | null;
};

export type TicketMessageView = {
  from: TicketAuthor;
  text: string;
  /** ISO-8601 UTC. */
  at: string;
};

/** SET-16d list row and thread. */
export type PlayerTicketView = {
  ticket_no: string;
  title: string;
  category: TicketCategory;
  source: TicketSource;
  status: TicketStatus;
  sla_hours: number;
  created_at: string;
  updated_at: string;
  messages: TicketMessageView[];
};

/** APP-12 / SET-17 view of one suspension. */
export type SuspensionView = {
  suspension_id: string;
  reason: SuspensionReason;
  /** SET-17 "Case" (`SX-BAN-30917`); the appeal keeps this number. */
  case_no: string;
  status: SuspensionStatus;
  starts_at: string;
  /** null = permanent (rule 11 shows a duration only when temporary). */
  ends_at: string | null;
  duration_days: number | null;
  /** Rule 15: one appeal per suspension. */
  can_appeal: boolean;
  appeal: { ticket_no: string; status: TicketStatus } | null;
};

/** Rule 19: the APP-12 status line states (Sent / In review / Reply + text / Upheld / Reversed). */
export enum SupportLineState {
  SENT = 'sent',
  IN_REVIEW = 'in_review',
  REPLY = 'reply',
  UPHELD = 'upheld',
  REVERSED = 'reversed',
}

/** One APP-12 status line: the appeal, or the latest Report a problem ticket. */
export type SupportStatusLine = {
  ticket_no: string;
  state: SupportLineState;
  /** The latest Support reply (Reply, Upheld, Reversed); null before one. */
  reply: string | null;
  /** ISO-8601 UTC of that reply, or of the ticket when there is none. */
  at: string;
};

/** APP-12 status feed for a suspended Captain (rules 18–19). */
export type SuspendedSupportStatus = {
  appeal: SupportStatusLine | null;
  /** The latest SET-18c ticket on this suspension. */
  ticket: SupportStatusLine | null;
  /** Rule 18: false while a SET-18c ticket on this suspension is still open. */
  can_report: boolean;
};

export type StaffPlayerRef = {
  player_id: string | null;
  username: string | null;
};

/** ADM-21a row. */
export type AdminTicketRow = {
  ticket_no: string;
  title: string;
  category: TicketCategory;
  source: TicketSource;
  status: TicketStatus;
  sla: TicketSla;
  due_at: string;
  over_sla: boolean;
  player: StaffPlayerRef;
  created_at: string;
  updated_at: string;
};

/** ADM-21b detail. */
export type AdminTicketDetail = AdminTicketRow & {
  description: string;
  device: TicketDevice;
  context: TicketContext;
  attachments: { kind: AttachmentKind; bytes: number; mime: string }[];
  messages: (TicketMessageView & { staff: StaffPlayerRef | null })[];
  suspension: SuspensionView | null;
};

/** ADM-20 appeal row. */
export type AdminAppealRow = {
  ticket_no: string;
  player: StaffPlayerRef;
  suspension: { ends_at: string | null; duration_days: number | null };
  reason: SuspensionReason;
  filed_at: string;
  status: TicketStatus;
  decision: AppealDecision | null;
};

/** ADM-20 appeal detail: suspension, linked flags, appeal text. */
export type AdminAppealDetail = AdminAppealRow & {
  suspension_view: SuspensionView;
  linked_case: {
    case_id: string;
    reports: number;
    status: string;
  } | null;
  /** BF34a #12: anti-cheat flags behind the suspension (ADM-19b Suspend). */
  linked_flag_ids: string[];
  appeal_text: string;
  messages: TicketMessageView[];
};
