import { StaffRole } from "../../lib/access/permissions";

/**
 * Push actions per role, for showing or disabling buttons on the ADM-22…29
 * pages. Mirrors the DriftGame notification admin role matrix; the game
 * decides every request.
 */
export type PushPermission =
  | "read"
  | "writeCampaign"
  | "writeTemplate"
  | "test"
  | "reschedule"
  | "pause"
  | "approve"
  | "emergency"
  | "guardrailWrite";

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
