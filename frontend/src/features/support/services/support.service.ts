import api from "../../../lib/api";
import type {
  AppealDecision,
  AppealDetail,
  AppealRow,
  SuspensionView,
  TicketDetail,
  TicketKpis,
  TicketRow,
  TicketStatus,
} from "../support.type";
import type { ReportPlayerRef } from "../../report/report.type";

export type Section<T> = { data: T | null; error: string | null };

export type PlayerLookup = {
  profile: Record<string, unknown> & {
    id: string;
    playerId: string;
    firstName: string | null;
    lastName: string | null;
    accStatus: number;
    role?: number;
  };
  signIns: Section<{ authType: number; authId: string; status: number; linkedAt: string }[]>;
  balances: Section<Record<string, number>>;
  inventory: Section<Record<string, unknown>>;
  crew: Section<Record<string, unknown>>;
  ranks: Section<Record<string, unknown>[]>;
  missions: Section<Record<string, unknown>[]>;
  inbox: Section<InboxRow[]>;
  recentMatches: Section<Record<string, unknown>[]>;
  deletionRequests: Section<Record<string, unknown>[]>;
};

export type InboxRow = {
  id: string;
  type: string;
  category: string;
  text: { en: string; ar: string } | null;
  /** SX-75: English title / body the Captain reads (from the game's Inbox template); null if none. */
  title?: string | null;
  body?: string | null;
  deeplink: string | null;
  retention: string;
  readAt: string | null;
  createdAt: string;
  expiresAt: string | null;
};

export const fetchPlayerLookup = (userId: string) =>
  api.get<{ data: PlayerLookup }>(`/admin/player-lookup/${userId}`);

export const sendInboxNotice = (data: {
  userIds: string[];
  /** NEW-13: staff title, shown in place of the fixed one. */
  title: { en: string; ar: string };
  text: { en: string; ar: string };
  reason: string;
}) => api.post<{ message: string; data: { sent: number } }>(`/admin/inbox/notice`, data);

// ------------------------------------------------------------------ M13 Customer Support (ADM-17b, ADM-20, ADM-21)

export const fetchTickets = (params: { status?: string; category?: string; page: number; limit: number }) =>
  api.get<{ data: TicketRow[]; total: number; kpis: TicketKpis }>("/admin/support/tickets", { params });

export const fetchTicket = (ticketNo: string) =>
  api.get<{ data: TicketDetail }>(`/admin/support/tickets/${encodeURIComponent(ticketNo)}`);

/** The stored screenshot or client log, as a blob (the API needs the Bearer token). */
export const fetchTicketAttachment = (ticketNo: string, kind: "screenshot" | "log") =>
  api.get<Blob>(`/admin/support/tickets/${encodeURIComponent(ticketNo)}/attachments/${kind}`, {
    responseType: "blob",
  });

export const replyToTicket = (ticketNo: string, body: { text: string; status: Exclude<TicketStatus, "open"> }) =>
  api.post<{ data: TicketDetail }>(`/admin/support/tickets/${encodeURIComponent(ticketNo)}/reply`, body);

/** M21 ADM-21b "Rename Cards": cards held by the ticket's Captain (null when the ticket is gone). */
export const fetchTicketRenameCards = (ticketNo: string) =>
  api.get<{ data: { ticket_no: string; rename_cards: number | null } }>(
    `/admin/support/tickets/${encodeURIComponent(ticketNo)}/rename-cards`,
  );

/** M21 ADM-21b Grant Rename Card: one card per click; a retry with the same key grants nothing more. */
export const grantTicketRenameCard = (ticketNo: string, idempotencyKey: string) =>
  api.post<{ data: { ticket_no: string; granted: boolean; rename_cards: number } }>(
    `/admin/support/tickets/${encodeURIComponent(ticketNo)}/rename-card`,
    { idempotencyKey },
  );

export const fetchAppeals = (params: { status?: string; page: number; limit: number }) =>
  api.get<{ data: AppealRow[]; total: number }>("/admin/support/appeals", { params });

export const fetchAppeal = (ticketNo: string) =>
  api.get<{ data: AppealDetail }>(`/admin/support/appeals/${encodeURIComponent(ticketNo)}`);

export const decideAppeal = (ticketNo: string, body: { decision: AppealDecision; text: string }) =>
  api.post<{ data: AppealDetail }>(`/admin/support/appeals/${encodeURIComponent(ticketNo)}/decision`, body);

export const fetchSuspensions = (playerId: string) =>
  api.get<{ data: { player: ReportPlayerRef; suspensions: SuspensionView[] } }>(
    `/admin/support/players/${encodeURIComponent(playerId)}/suspensions`,
  );
