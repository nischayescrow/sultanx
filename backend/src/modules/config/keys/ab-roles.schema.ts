import * as z from 'zod';

/**
 * Actions on the `ab` registry (M26, Maulik §65 M1):
 * - `create`: a new experiment in the registry;
 * - `edit`: spec fields, review, pause/stop wording, decisions, auto-stop rules;
 * - `approve`: the governance sign-off (state → approved, config approval);
 * - `ramp`: start, resume, pause, stop, roll out or a traffic change.
 */
export const AB_ROLE_ACTIONS = ['create', 'edit', 'approve', 'ramp'] as const;
export type AbRoleAction = (typeof AB_ROLE_ACTIONS)[number];

/** Staff roles that may hold an A/B action (4, 5, 7 have no game rights, M26a). */
export const AB_ROLE_NAMES = ['ADMIN', 'LIVE_OPS', 'DESIGN', 'LEAD'] as const;
export type AbRoleName = (typeof AB_ROLE_NAMES)[number];

const roleList = z
  .array(z.enum(AB_ROLE_NAMES))
  .min(1)
  .max(AB_ROLE_NAMES.length)
  .refine((r) => new Set(r).size === r.length, 'roles repeat')
  .refine((r) => r.includes('ADMIN'), 'ADMIN keeps every action');

/**
 * `ab_roles` key: who may do what on experiments. A config value, so the
 * mapping changes without a release. ADMIN only, reason required.
 *
 * BF34a #15 (Maulik §97; GDD A/B Testing › Governance "Admin roles"):
 * "Drafts: LIVE_OPS, DESIGN. Low = 1 approval (LEAD or DESIGN). Medium =
 * LEAD + DESIGN. High = DESIGN review, then LEAD (Bilkesh) approves." And
 * (BF68 item 16, Maulik §140 update 9; GDD Admin roles): "ADMIN can do
 * everything except LEAD approvals." So:
 * - `create`: the drafters (ADMIN, LIVE_OPS, DESIGN);
 * - `edit`: the drafters, plus LEAD, who kept `edit` from M26 (decision log
 *   "Owner + approver", shift plans);
 * - `approve`: the reviewers the tier rules count (ADMIN, DESIGN, LEAD); the
 *   tier rule itself is `approvalGap` (ab-admin.rules): ADMIN fills the
 *   DESIGN slot only, the LEAD slot needs a LEAD;
 * - `ramp`: unchanged (ADMIN, LEAD): the GDD row names no ramp role.
 * Migration `bf34aAbRolesGdd` moves a live value still equal to the M26
 * default (`AB_ROLES_M26_DEFAULTS`) to these.
 */
export const abRolesSchema = z.strictObject({
  create: roleList,
  edit: roleList,
  approve: roleList,
  ramp: roleList,
});

export type AbRoles = z.infer<typeof abRolesSchema>;

export const AB_ROLES_DEFAULTS: AbRoles = {
  create: ['ADMIN', 'LIVE_OPS', 'DESIGN'],
  edit: ['ADMIN', 'LIVE_OPS', 'DESIGN', 'LEAD'],
  approve: ['ADMIN', 'DESIGN', 'LEAD'],
  ramp: ['ADMIN', 'LEAD'],
};

/** The M26 default (Maulik §65 M1: ADMIN and LEAD only), before BF34a. */
export const AB_ROLES_M26_DEFAULTS: AbRoles = {
  create: ['ADMIN', 'LEAD'],
  edit: ['ADMIN', 'LEAD'],
  approve: ['ADMIN', 'LEAD'],
  ramp: ['ADMIN', 'LEAD'],
};
