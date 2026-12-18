import { ROLE_LABEL } from "../../lib/access/role-labels";
import type { ConfigVersionRow } from "./game-config.type";

/**
 * Lobby Config #11 (Ashish 2026-12-14, ADM-47): only Lead (Bilkesh) gives LEAD
 * approvals: ranked activation (one Lead action, no draft), rank carry % changes, Prosperity,
 * deals and prices, High-tier A/B tests, Battle Pass prices and live-pass changes. ADMIN has
 * everything else.
 * For every approval the same login can never draft and approve one change.
 * The game enforces both; the admin only explains why a button is off.
 */
export const canGiveLeadApproval = (roleKey: string | undefined): boolean => roleKey === "LEAD";

export const NOT_LEAD_REASON = `Only ${ROLE_LABEL.lead} gives LEAD approvals.`;
export const DRAFTER_REASON = "You drafted this version; the same login can't approve it.";

/** Why the signed-in staff member can't approve `row`, or null when they can. */
export const approveBlockReason = (
  row: Pick<ConfigVersionRow, "createdById">,
  roleKey: string | undefined,
  me: string | undefined,
): string | null => {
  if (!canGiveLeadApproval(roleKey)) return NOT_LEAD_REASON;
  if (me && row.createdById && row.createdById === me) return DRAFTER_REASON;
  return null;
};
