import {
  ReportCaseStatus,
  ReportReason,
  ReportSurface,
} from '../schemas/player-report.schema';

/** A Captain on an admin report row; null fields when the account is gone. */
export type ReportPlayerRef = {
  player_id: string | null;
  username: string | null;
};

/** ADM-18a queue row. */
export type ReportCaseRow = {
  case_id: string;
  reason: ReportReason;
  reported: ReportPlayerRef;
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
  reason: ReportReason;
  status: ReportCaseStatus;
  reported: ReportPlayerRef;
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
