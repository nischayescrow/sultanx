/** ADM-18 Reports (M10): shapes of DriftGame's `/reports/admin` API. */
export type ReportReason = "harassment" | "offensive_profile" | "cheating";
/** `suspended`: closed by ADM-18b Suspend (M13); `name_removed`: closed by Remove Username (M21). */
export type ReportCaseStatus = "open" | "dismissed" | "suspended" | "name_removed";

/** Case state labels (queue chip, Status filter, closed banner). */
export const CASE_STATUS_LABELS: Record<ReportCaseStatus, string> = {
  open: "open",
  dismissed: "dismissed",
  suspended: "suspended",
  name_removed: "name removed",
};

export type ReportPlayerRef = { player_id: string | null; username: string | null };

export type ReportCaseRow = {
  case_id: string;
  reason: ReportReason;
  reported: ReportPlayerRef;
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
  reported: ReportPlayerRef;
  reports: { reporter: ReportPlayerRef; surface: string; created_at: string }[];
  oldest_at: string;
  latest_at: string;
  reviewed_at: string | null;
  note: string | null;
};

/** The three fixed reasons (Friend System R27), as the game app shows them. */
export const REASON_LABELS: Record<ReportReason, string> = {
  harassment: "Harassment",
  offensive_profile: "Offensive Username or profile",
  cheating: "Cheating",
};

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
