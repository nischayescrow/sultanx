import { StaffRole } from "../../lib/access/permissions";

/**
 * Push actions per role. Mirrors backend
 * push-notification/notification-access.ts; the backend decides every request.
 */
export type PushPermission =
  | "read"
  | "writeCampaign"
  | "writeTemplate"
  | "groupWrite"
  | "test"
  | "reschedule"
  | "pause"
  | "approve"
  | "emergency"
  | "guardrailWrite";

/** Group editing is ADMIN-only (custom groups are not in the GDD). */
const EDITOR: PushPermission[] = ["read", "writeCampaign", "writeTemplate", "test"];

const MATRIX: Record<number, PushPermission[]> = {
  [StaffRole.LIVE_OPS]: [...EDITOR, "reschedule", "pause"],
  [StaffRole.MARKETING]: EDITOR,
  [StaffRole.VIEWER]: ["read"],
  [StaffRole.LEAD]: ["read", "approve"],
};

export const canPush = (role: number | null | undefined, action: string) => {
  if (role === StaffRole.ADMIN) return true;
  return (MATRIX[role ?? -1] ?? []).includes(action as PushPermission);
};
