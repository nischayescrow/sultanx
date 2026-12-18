import { StaffRole, STAFF_ROLE_LABELS } from "./permissions.ts";

/**
 * ADM-IMP-002: the panel names the ROLE that approves, reviews or supplies
 * something, never a person. Any account with the role can do the action, so
 * nothing here changes when the team does. Use `ROLE_LABEL.lead` in screen text
 * instead of typing a name. If a real person must be shown (who actually
 * approved or alerted), read it from the record (`by_name`,
 * `submitted_by_name`, the audit row), not from this file.
 */
export const ROLE_LABEL = {
  /** Gives every LEAD approval (prices, deals, Prosperity, ranked activation…). */
  lead: STAFF_ROLE_LABELS[StaffRole.LEAD],
  /** Reviews design changes and moves a design-change request on. */
  design: STAFF_ROLE_LABELS[StaffRole.DESIGN],
  /** Supplies item and title art. A team, not a staff role. */
  art: "Art team",
} as const;
