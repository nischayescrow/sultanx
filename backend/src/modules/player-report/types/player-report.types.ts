import {
  CaseReason,
  CrewReportReason,
  ReportCaseStatus,
  ReportReason,
  ReportSurface,
  ReportTarget,
} from '../schemas/player-report.schema';

/**
 * English reason names, as SOC-10a / SOC-14c show them; the `{category}` of
 * NT-037 / NT-038 (M21 round 2). Arabic comes with Phase 2.
 */
export const CASE_REASON_LABELS: Readonly<Record<CaseReason, string>> = {
  [ReportReason.HARASSMENT]: 'Harassment',
  [ReportReason.OFFENSIVE_PROFILE]: 'Offensive Username or profile',
  [ReportReason.CHEATING]: 'Cheating',
  [CrewReportReason.OFFENSIVE_CREW_NAME]: 'Offensive Crew name',
  [CrewReportReason.IMPERSONATION]: 'Impersonation',
  [CrewReportReason.SPAM_ADVERTISING]: 'Spam / advertising',
};

/** A Captain on an admin report row; null fields when the account is gone. */
export type ReportPlayerRef = {
  player_id: string | null;
  username: string | null;
};

/**
 * The reported crew on a crew case (M21 round 2, SOC-14c); null fields when
 * the crew was disbanded. `crew_id` is the Crew ID shown to Captains.
 */
export type ReportCrewRef = {
  crew_id: string | null;
  name: string | null;
  tag: string | null;
};

/** ADM-18a queue row. */
export type ReportCaseRow = {
  case_id: string;
  reason: CaseReason;
  /** `player` (default) or `crew`. */
  target: ReportTarget;
  /** The reported Captain; all null on a crew case. */
  reported: ReportPlayerRef;
  /** The reported crew on a crew case; null on a Captain case. */
  crew: ReportCrewRef | null;
  /** Distinct reporters. */
  reports: number;
  surfaces: string[];
  /** ISO-8601 UTC. */
  oldest_at: string;
  latest_at: string;
  status: ReportCaseStatus;
};

/** ADM-18b case. */
export type ReportCaseDetail = {
  case_id: string;
  reason: CaseReason;
  status: ReportCaseStatus;
  target: ReportTarget;
  reported: ReportPlayerRef;
  crew: ReportCrewRef | null;
  reports: {
    reporter: ReportPlayerRef;
    surface: ReportSurface;
    created_at: string;
  }[];
  oldest_at: string;
  latest_at: string;
  reviewed_at: string | null;
  note: string | null;
};
