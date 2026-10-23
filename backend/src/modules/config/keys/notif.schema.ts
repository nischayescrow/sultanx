import * as z from 'zod';

const categoryFlags = z.strictObject({
  economy: z.boolean(),
  progression: z.boolean(),
  liveops: z.boolean(),
  social: z.boolean(),
  monetization: z.boolean(),
  system: z.boolean(),
});

/**
 * `notif` key: the push kill switch (Rules #13, Guardrails "Kill switch",
 * ADM-26): a global flag + one flag per category, checked before every send
 * batch. Inbox writes are never stopped. Edited only through
 * `POST /v1/admin/killswitch` (ADMIN, password re-check, mandatory reason).
 */
export const notifSchema = z.strictObject({
  global_enabled: z.boolean(),
  categories: categoryFlags,
});

export type NotifConfig = z.infer<typeof notifSchema>;

export const NOTIF_DEFAULTS: NotifConfig = {
  global_enabled: true,
  categories: {
    economy: true,
    progression: true,
    liveops: true,
    social: true,
    monetization: true,
    system: true,
  },
};
