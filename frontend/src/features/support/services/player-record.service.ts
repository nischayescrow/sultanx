import api from "../../../lib/api";
import type {
  LedgerAsset,
  PlayerRecord,
  PlayerSummaryRow,
  UnblockResult,
  CaptainHistoryRow,
} from "../player-record.type";

/** BF34a #10 · ADM-17a rows for up to 50 Player IDs (Support + Admin). */
export const fetchPlayerSummary = (playerIds: string[]) =>
  api.get<{ data: PlayerSummaryRow[] }>("/admin/support/players/summary", {
    params: { ids: playerIds.join(",") },
  });

/** BF34a #10 + NEW-9 · ADM-17b record plus one ledger page (Support + Admin). */
export const fetchPlayerRecord = (
  playerId: string,
  params: { asset?: LedgerAsset; cursor?: string; limit?: number } = {},
) =>
  api.get<{ data: PlayerRecord }>(`/admin/support/players/${encodeURIComponent(playerId)}/record`, {
    params,
  });

/** BF34a #10 · ADM-17b Grant Rename Card by player: one card per key; a retry with the same key grants nothing more. */
export const grantPlayerRenameCard = (playerId: string, idempotencyKey: string, reason: string) =>
  api.post<{ data: { player_id: string; granted: boolean; rename_cards: number } }>(
    `/admin/support/players/${encodeURIComponent(playerId)}/rename-card`,
    { idempotencyKey, reason },
  );

/** BF34a NEW-11 · ADM-17b Unblock with a reason (DriftGame: Admin + Lead). */
export const unblockPlayer = (playerId: string, reason: string) =>
  api.post<{ data: UnblockResult }>(`/admin/support/players/${encodeURIComponent(playerId)}/unblock`, {
    reason,
  });

/** One idempotency key per click (game rule `^[A-Za-z0-9:_.-]{8,100}$`). */
export const newGrantKey = (prefix: string) =>
  `${prefix}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 10)}`;

/**
 * Maulik §106 · Support's "Captain's history": this Captain's moderation audit
 * rows, newest first; `before` (the last row's `at`) pages back. The game allows
 * Support, Live Ops, Design, QA and Admin (limit 1–100, default 50).
 */
export const fetchCaptainHistory = (playerId: string, before?: string, limit = 50) =>
  api.get<{ data: CaptainHistoryRow[]; next_before: string | null }>(
    `/admin/support/players/${encodeURIComponent(playerId)}/history`,
    { params: { limit, ...(before ? { before } : {}) } },
  );
