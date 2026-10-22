import api from "../../../lib/api";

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
  deeplink: string | null;
  retention: string;
  readAt: string | null;
  createdAt: string;
  expiresAt: string | null;
};

export type AntiCheatFlagRow = {
  id: string;
  matchId: string;
  userId: string;
  playerId: string | null;
  playerName: string | null;
  slot: number;
  mode: string;
  level: "none" | "review" | "hold" | "void";
  status: "open" | "released" | "voided" | "closed";
  reasons: string[];
  findings: Record<string, unknown>[];
  physicsV: number;
  createdAt: string | null;
};

export const fetchPlayerLookup = (userId: string) =>
  api.get<{ data: PlayerLookup }>(`/admin/player-lookup/${userId}`);

export const sendInboxNotice = (data: {
  userIds: string[];
  text: { en: string; ar: string };
  deeplink?: string;
  reason?: string;
}) => api.post<{ message: string; data: { sent: number } }>(`/admin/inbox/notice`, data);

export const searchAntiCheatFlags = (
  filters: { status?: string; level?: string; userId?: string },
  limit: number,
  page: number,
) => {
  const params = new URLSearchParams({ limit: String(limit), page: String(page) });
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return api.get<{ data: AntiCheatFlagRow[]; total: number }>(
    `/admin/anti-cheat/flags?${params.toString()}`,
  );
};

export const fetchAntiCheatOpenCounts = () =>
  api.get<{ data: Record<string, number> }>(`/admin/anti-cheat/open-counts`);
