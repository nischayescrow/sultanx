/** M13 Customer Support: shapes of DriftGame's `/support/admin` API (ADM-17b, ADM-20, ADM-21). */
import { REASON_LABELS, type ReportPlayerRef, type ReportReason } from "../report/report.type";
import type { TicketPurchase } from "./player-record.type";

/**
 * A suspension's reason category: a report reason, or `other` for a ban made
 * without one (Customer Support rule 17; the game shows "Terms of Service violation").
 */
export type SuspensionReason = ReportReason | "other";

export type TicketCategory =
  | "account"
  | "purchases"
  | "gameplay"
  | "progression"
  | "bans_reports"
  | "technical";
export type TicketStatus = "open" | "in_review" | "resolved";
export type TicketSla = "payment" | "circle" | "standard" | "ban_appeal";
export type TicketSource = "help" | "report_match" | "report_purchase" | "report_suspended" | "appeal";
export type SuspensionStatus = "active" | "ended" | "reversed";
export type AppealDecision = "uphold" | "reverse";

export type SuspensionView = {
  suspension_id: string;
  reason: SuspensionReason;
  case_no: string;
  status: SuspensionStatus;
  starts_at: string;
  /** null = permanent. */
  ends_at: string | null;
  duration_days: number | null;
  can_appeal: boolean;
  appeal: { ticket_no: string; status: TicketStatus } | null;
};

export type TicketMessage = { from: "player" | "support"; text: string; at: string };

export type TicketRow = {
  ticket_no: string;
  title: string;
  category: TicketCategory;
  source: TicketSource;
  status: TicketStatus;
  sla: TicketSla;
  due_at: string;
  over_sla: boolean;
  player: ReportPlayerRef;
  created_at: string;
  updated_at: string;
};

export type TicketDetail = TicketRow & {
  description: string;
  device: { device: string; os: string; app_version: string };
  context: { match_id: string | null; order_id: string | null; item: string | null };
  attachments: { kind: "screenshot" | "log"; bytes: number; mime: string }[];
  messages: (TicketMessage & { staff: ReportPlayerRef | null })[];
  suspension: SuspensionView | null;
  /** BF34a #13 · ADM-21b Purchase panel: the order's state and the store support link. */
  purchase?: TicketPurchase | null;
};

export type TicketKpis = { open: number; over_sla: number; in_review: number; resolved: number };

export type AppealRow = {
  ticket_no: string;
  player: ReportPlayerRef;
  suspension: { ends_at: string | null; duration_days: number | null };
  reason: SuspensionReason;
  filed_at: string;
  status: TicketStatus;
  decision: AppealDecision | null;
};

export type AppealDetail = AppealRow & {
  suspension_view: SuspensionView;
  linked_case: { case_id: string; reports: number; status: string } | null;
  /** BF34a #12: anti-cheat flags behind the suspension (ADM-19b Suspend). */
  linked_flag_ids?: string[];
  appeal_text: string;
  messages: TicketMessage[];
};

/** Customer Support rule 3, as ADM-21a's chips name them. */
export const CATEGORY_LABELS: Record<TicketCategory, string> = {
  account: "Account",
  purchases: "Purchases",
  gameplay: "Gameplay & Modes",
  progression: "Progression",
  bans_reports: "Bans & Reports",
  technical: "Technical",
};

/** ADM-21a SLA column (rule 7). */
export const SLA_LABELS: Record<TicketSla, string> = {
  payment: "Payment · 24 h",
  circle: "Sultan's VIP Circle · 24 h",
  standard: "Standard · 48 h",
  ban_appeal: "Ban appeal",
};

export const STATUS_LABELS: Record<TicketStatus, string> = {
  open: "Open",
  in_review: "In review",
  resolved: "Resolved",
};

export const STATUS_COLOR: Record<TicketStatus, "warning" | "info" | "default"> = {
  open: "warning",
  in_review: "info",
  resolved: "default",
};

export const DECISION_LABELS: Record<AppealDecision, string> = {
  uphold: "Upheld",
  reverse: "Reversed",
};

/** Suspension reasons: the report reasons plus `other` (a ban made without one, rule 17). */
export const SUSPENSION_REASON_LABELS: Record<SuspensionReason, string> = {
  ...REASON_LABELS,
  other: "Other",
};

export const SUSPENSION_LABELS: Record<SuspensionStatus, string> = {
  active: "Active",
  ended: "Ended",
  reversed: "Reversed on appeal",
};

/** "7 days" or "Permanent" (rule 11 shows a duration only when temporary). */
export const lengthOf = (s: { ends_at: string | null; duration_days: number | null }) =>
  s.ends_at === null ? "Permanent" : `${s.duration_days ?? "?"} day${s.duration_days === 1 ? "" : "s"}`;
