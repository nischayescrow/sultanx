/** ADM-18 Reports (M10): shapes of DriftGame's `/reports/admin` API. */
/** The Captain reasons (Friend System R27, SOC-10a). */
export type CaptainReportReason = "harassment" | "offensive_profile" | "cheating";
/** M21 round 2: the crew's own reasons (SOC-14c; Ashish 2026-11-23). */
export type CrewReportReason = "offensive_crew_name" | "impersonation" | "spam_advertising";
/**
 * A case's reason. A Captain case has a Captain reason. A crew case (SOC-14c) has a crew reason, or
 * Harassment / Cheating, where only Dismiss applies.
 */
export type ReportReason = CaptainReportReason | CrewReportReason;
/**
 * `suspended`: closed by ADM-18b Suspend (M13); `name_removed`: closed by Remove Username (M21) or, on a
 * crew case, Remove Crew name (M21 round 2).
 */
export type ReportCaseStatus = "open" | "dismissed" | "suspended" | "name_removed";

/** Case state labels (queue chip, Status filter, closed banner). */
export const CASE_STATUS_LABELS: Record<ReportCaseStatus, string> = {
  open: "open",
  dismissed: "dismissed",
  suspended: "suspended",
  name_removed: "name removed",
};

export type ReportPlayerRef = { player_id: string | null; username: string | null };

/** M21 round 2: a case is about a Captain or, from SOC-14c Report crew (Crew System R18), a crew. */
export type ReportTarget = "player" | "crew";

/** The reported crew; `crew_id` is the Crew ID Captains see. All null once the crew is disbanded. */
export type ReportCrewRef = { crew_id: string | null; name: string | null; tag: string | null };

export type ReportCaseRow = {
  case_id: string;
  reason: ReportReason;
  target: ReportTarget;
  /** All null on a crew case. */
  reported: ReportPlayerRef;
  /** Null on a Captain case. */
  crew: ReportCrewRef | null;
  reports: number;
  surfaces: string[];
  oldest_at: string;
  latest_at: string;
  status: ReportCaseStatus;
};

export type ReportCaseDetail = {
  case_id: string;
  reason: ReportReason;
  status: ReportCaseStatus;
  target: ReportTarget;
  reported: ReportPlayerRef;
  crew: ReportCrewRef | null;
  reports: { reporter: ReportPlayerRef; surface: string; created_at: string }[];
  oldest_at: string;
  latest_at: string;
  reviewed_at: string | null;
  note: string | null;
  /**
   * BF34a #11 · ADM-18b Evidence · chat: each reporter's chat snapshot (newest message first;
   * `original` = unfiltered text, only when the filter changed it). Empty on crew cases, non-chat
   * reports and expired snapshots.
   */
  chat_evidence?: ReportChatEvidence[];
  /** BF34a #11 · ADM-18c: earlier cases on the same Captain (or crew) closed with a name removal. */
  earlier_removals?: number;
};

export type ReportChatEvidence = {
  reporter: ReportPlayerRef;
  captured_at: string;
  messages: { at: string; text: string; original: string | null }[];
};

/** The reasons as the game app shows them: Captain (Friend System R27), then crew (M21 round 2). */
export const REASON_LABELS: Record<ReportReason, string> = {
  harassment: "Harassment",
  offensive_profile: "Offensive Username or profile",
  cheating: "Cheating",
  offensive_crew_name: "Offensive Crew name",
  impersonation: "Impersonation",
  spam_advertising: "Spam / advertising",
};

/** The Captain reasons (Friend System R27): the only ones Users → Block accepts as a ban reason. */
export const CAPTAIN_REASONS: readonly CaptainReportReason[] = ["harassment", "offensive_profile", "cheating"];

/** The crew reasons, in SOC-14c order (Offensive Crew name is the default). */
export const CREW_REASONS: readonly CrewReportReason[] = ["offensive_crew_name", "impersonation", "spam_advertising"];

export const isCrewReason = (r: ReportReason): r is CrewReportReason =>
  (CREW_REASONS as readonly string[]).includes(r);

/** Where the report was sent from (Friend System R26). */
export const SURFACE_LABELS: Record<string, string> = {
  search: "Search",
  friend_list: "Friend list",
  recent: "Recent Players",
  room: "Room",
  match_players: "In-match players",
  post_match: "Post-match",
  leaderboard: "Leaderboard",
  profile: "Profile",
  chat: "Chat",
  crew: "Crew",
};

/** Short case label from the id (the full id stays in the URL). */
export const caseLabel = (id: string) => `RPT-${id.slice(-6).toUpperCase()}`;

/** "3 d", "5 h", "12 min" since an ISO time. */
export const ageOf = (iso: string, now = Date.now()) => {
  const min = Math.max(0, Math.floor((now - Date.parse(iso)) / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d`;
};
