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
 * `ab_roles` key: who may do what on experiments. The GDD names Product /
 * Data / design lead / economy owner, which are not staff roles; Ashish maps
 * them (§50). Until then only ADMIN and LEAD (Maulik §65 M1). A config
 * value, so the mapping changes without a release. ADMIN only, reason
 * required.
 */
export const abRolesSchema = z.strictObject({
  create: roleList,
  edit: roleList,
  approve: roleList,
  ramp: roleList,
});

export type AbRoles = z.infer<typeof abRolesSchema>;

export const AB_ROLES_DEFAULTS: AbRoles = {
  create: ['ADMIN', 'LEAD'],
  edit: ['ADMIN', 'LEAD'],
  approve: ['ADMIN', 'LEAD'],
  ramp: ['ADMIN', 'LEAD'],
};
