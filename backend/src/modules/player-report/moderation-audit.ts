import type { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';

/**
 * Row 33 (Ashish FINAL) "Other decisions": every moderation decision about a
 * Captain (report Dismiss / Suspend / Remove Username, Block (ban), Unblock)
 * files its audit row under `player:<Player ID>`, so ADM-39 can list one
 * Captain's decisions (`/audit?target=player:<id>`). The Player ID is the
 * public 10-digit id staff see on ADM-17 / ADM-18.
 */
export const PLAYER_AUDIT_PREFIX = 'player:';

export const playerAuditTarget = (playerId: string) =>
  `${PLAYER_AUDIT_PREFIX}${playerId}`;

/**
 * Sets the Captain target on the current admin call's audit row (the first
 * `record()` of a call fills that row; only target is set). Nothing when the
 * Player ID is unknown (a deleted account) or no audit service is wired (a
 * unit test that builds the service by hand).
 */
export async function auditPlayerDecision(
  audit: AdminAuditService | undefined,
  playerId: string | null | undefined,
): Promise<void> {
  if (!audit || !playerId) return;
  await audit.record({ target: playerAuditTarget(playerId) });
}
