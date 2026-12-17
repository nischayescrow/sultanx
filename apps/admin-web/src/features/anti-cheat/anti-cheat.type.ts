import api from "../../lib/api";
import type { SuspensionView } from "../support/support.type";
import type { ReclaimView } from "./reclaim-display";

/**
 * BF34a #12 (ADM-19a queue, ADM-19b flag case; Anti-Cheat › Detection layers
 * 6–10, Enforcement 11–16). Data from DriftGame's `anti-cheat/admin` routes
 * through `/admin/anti-cheat`. Reads: Support + Admin. Decisions: Admin only.
 */

export type AcLayer = "L1" | "L2" | "L3" | "L4" | "L5";
export type AcConfidence = "low" | "medium" | "high";
export type AcAction = "review" | "void" | "suspend" | "reclaim";
export type FlagStatus = "open" | "released" | "voided" | "suspended" | "closed";
export type FlagOutcome = "release" | "void" | "suspend" | "reclaim";

type PlayerRef = { player_id: string | null; username: string | null };

/** BF69: the `reclaim` block also has optional LXP / RXP / EXP / level / rank fields; see `reclaim-display.ts`. */
export type { ReclaimView, LadderPlace } from "./reclaim-display";

export type FlagView = {
  flag_id: string;
  match_id: string;
  mode: string;
  slot: number;
  player: PlayerRef;
  layer: AcLayer | null;
  layers: AcLayer[];
  layer_name: string | null;
  /** From the `anti_cheat_layers` config key: the reviewer never sets it. */
  confidence: AcConfidence | null;
  default_action: AcAction | null;
  level: string;
  reasons: string[];
  status: FlagStatus;
  auto_closed_reason: string | null;
  outcome: FlagOutcome | null;
  decided_by: PlayerRef | null;
  decided_at: string | null;
  decision_reason: string | null;
  suspension_id: string | null;
  reclaim: ReclaimView | null;
  created_at: string | null;
};

export type FlagDetail = FlagView & {
  findings: { rule: string; layer: AcLayer | null; verdict: string; detail: string | null }[];
  settlement: { state: string | null; paid: boolean; verdict: string | null; rc_granted: number };
  earlier_flags: {
    flag_id: string;
    match_id: string;
    mode: string;
    layer: AcLayer | null;
    level: string;
    status: FlagStatus;
    outcome: FlagOutcome | null;
    created_at: string | null;
  }[];
  suspension: SuspensionView | null;
};

export type FlagCounts = {
  open: number;
  voided: number;
  suspended: number;
  released: number;
  auto_voided: number;
  period_days: number;
  since: string;
};

export type LayerDefault = {
  layer: AcLayer;
  name: string;
  default_action: AcAction | null;
  confidence: AcConfidence | null;
};

export type SuspendBody = { reason: string; permanent: boolean; duration_days?: number; note?: string };

const enc = encodeURIComponent;

export const fetchFlags = (q: { status?: string; player_id?: string; page: number; limit: number }) => {
  const params = new URLSearchParams({ page: String(q.page), limit: String(q.limit) });
  if (q.status) params.set("status", q.status);
  if (q.player_id) params.set("player_id", q.player_id);
  return api.get<{ data: FlagView[]; total: number }>(`/admin/anti-cheat/flags?${params.toString()}`);
};

export const fetchFlag = (flagId: string) =>
  api.get<{ data: FlagDetail }>(`/admin/anti-cheat/flags/${enc(flagId)}`);

export const fetchFlagCounts = (days: number) =>
  api.get<{ data: FlagCounts }>(`/admin/anti-cheat/counts?days=${days}`);

export const fetchLayerDefaults = () => api.get<{ data: LayerDefault[] }>(`/admin/anti-cheat/layers`);

export const decideFlag = (flagId: string, outcome: FlagOutcome, body: { reason: string } | SuspendBody) =>
  api.post<{ data: { flag: FlagView; reclaim: ReclaimView | null } }>(
    `/admin/anti-cheat/flags/${enc(flagId)}/${outcome}`,
    body,
  );

// ------------------------------------------------------------------ copy (English, Phase 1)

export const AC_COPY = {
  crumb: "Players · Anti-Cheat",
  title: "Anti-cheat review",
  subtitle: "The server recomputes every score. Enforcement scales with confidence: review, void the match, or suspend.",
  footnote:
    "Layers: 1 server scoring · 2 physics and bounds · 3 statistical outliers · 4 multi-account and bots · 5 player reports. Outlier thresholds start loose and tighten with live data.",
  tileOpen: "Open flags",
  tileVoided: "Voided",
  tileSuspended: "Suspended",
  period: (days: number) => `Last ${days} days`,
  colFlag: "Flag",
  colPlayer: "Player",
  colWhere: "Where",
  colLayer: "Layer",
  colConfidence: "Confidence",
  colDefault: "Default (config)",
  filterStatus: "Status",
  filterPlayer: "Player ID",
  filterApply: "Filter",
  filterPeriod: "Period",
  all: "All",
  caseCrumb: "Players · Anti-cheat review",
  matchLine: (mode: string, matchId: string) => `${mode} match ${matchId}`,
  daysInvalid: "Days must be a whole number from 1 to 3650.",
  serverCheck: "Server check",
  noFindings: "No findings stored for this flag.",
  result: "Result",
  rcPaid: "RC this match paid",
  history: "Against own history and rank tier",
  earlierFlags: "Earlier flags",
  none: "None",
  enforcement: "Enforcement",
  confidenceNote: "Confidence comes from the layer's config; the reviewer never sets it.",
  defaultNote: (action: string) => `Default (config): ${action}`,
  apply: "Apply",
  adminOnly: "Only Admin can apply an outcome.",
  heldNote: "This result is on hold and was never paid; it can only be voided for now.",
  decided: "Decided",
  decidedBy: (who: string, when: string) => `${who} · ${when}`,
  reclaimLine: (r: ReclaimView) =>
    `RC taken back ${r.rc_taken} of ${r.rc_owed}${r.rc_short > 0 ? ` · ${r.rc_short} RC short (already spent)` : ""}`,
  reclaimRetry: "Reclaim the rest",
  incompleteTitle: "Decision saved, not complete",
  incompleteToast: "Saved, but not complete: press Reclaim on this flag to finish.",
  suspension: "Suspension",
  appeal: "Ban appeal",
  playerSees: "Player sees",
  playerSeesText: "'A match was not counted due to a validation issue.' Never the trigger.",
  playerSeesGap:
    "Not in the GDD: reclaim when the balance is already spent, and whether mission or achievement progress is reversed on a void.",
  suspendPermanent: "Permanent",
  suspendDays: "Days",
  suspendNote: "Note (staff only)",
  confirmTitle: (label: string, flag: string) => `${label} · ${flag}`,
  done: (label: string) => `${label} applied`,
  notFound: "Flag not found.",
  loading: "Loading…",
} as const;

/** ADM-19b enforcement options (Anti-Cheat › Enforcement 11–14). */
export const OUTCOMES: { id: FlagOutcome; action: AcAction; label: string; text: string }[] = [
  { id: "release", action: "review", label: "No action", text: "Review only; the player keeps playing." },
  { id: "void", action: "void", label: "Void the match", text: "No EXP, RXP or RC for this match." },
  {
    id: "suspend",
    action: "suspend",
    label: "Suspend",
    text: "Repeated violations, hack signature or confirmed farming. Suspension Screen + Ban Appeal.",
  },
  {
    id: "reclaim",
    action: "reclaim",
    label: "Reclaim",
    text: "Take back what this match paid: RC, LXP, RXP and EXP. Level and rank follow. On a decided flag it finishes what is still missing.",
  },
];

export const ACTION_LABELS: Record<AcAction, string> = {
  review: "Human review",
  void: "Void the match",
  suspend: "Suspend",
  reclaim: "Reclaim",
};

export const OUTCOME_LABELS: Record<FlagOutcome, string> = {
  release: "No action",
  void: "Match voided",
  suspend: "Suspended",
  reclaim: "Reclaimed",
};

export const STATUS_LABELS: Record<FlagStatus, string> = {
  open: "Open",
  released: "No action",
  voided: "Voided",
  suspended: "Suspended",
  closed: "Closed",
};

export const CONFIDENCE_LABELS: Record<AcConfidence, string> = { low: "Low", medium: "Medium", high: "High" };

export const CONFIDENCE_COLOR: Record<AcConfidence, "default" | "warning" | "error"> = {
  low: "default",
  medium: "warning",
  high: "error",
};

/** "Not set": the GDD gives no default for that layer yet (question to Ashish). */
export const NOT_SET = "Not set";

/** Board form "2 · Physics and bounds". */
export const layerLabel = (f: { layer: AcLayer | null; layer_name: string | null }) =>
  f.layer ? `${f.layer.slice(1)} · ${f.layer_name ?? ""}` : "—";

export const PERIODS = [7, 30, 90] as const;
