import * as z from 'zod';
import { localizedText } from './localized-text';

/** `ar` optional until Phase 2 (admin decision 2026-10-22). */
const message = localizedText(500);

/**
 * ADM-08b emergency category (BF34b #6, board chips): Security · Exploit ·
 * Backend incident. Staff-only; never sent to the client.
 */
export const MAINTENANCE_CATEGORIES = [
  'security',
  'exploit',
  'backend_incident',
] as const;
export type MaintenanceCategory = (typeof MAINTENANCE_CATEGORIES)[number];

/** Window id: also keys the once-only socket events of that window. */
const windowId = z
  .string()
  .regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'expected a ULID');

/**
 * `maintenance` key (MV-R1–R5): whole-game maintenance, global only (MV-R5).
 *
 * - `scheduled`: starts at `start_at`; banner and countdown before it, a
 *   warning at T−5 min, and running matches finish (MV-R1).
 * - `emergency`: live at once, no warning (MV-R2).
 * - `eta` is the estimated return time shown on APP-05 (MV-R3). A window ends
 *   only when an admin ends it.
 * - `banner_lead_s`: how long before `start_at` the advance banner (APP-06c)
 *   appears; null = from the moment the window is scheduled. The GDD gives no
 *   value (admin decision 2026-10-22: a config value).
 */
export const maintenanceSchema = z
  .strictObject({
    banner_lead_s: z
      .number()
      .int()
      .min(300)
      .max(30 * 86_400)
      .nullable()
      .default(null),
    scheduled: z
      .strictObject({
        id: windowId,
        start_at: z.iso.datetime(),
        eta: z.iso.datetime().nullable(),
        message,
      })
      .nullable(),
    emergency: z
      .strictObject({
        id: windowId,
        started_at: z.iso.datetime(),
        eta: z.iso.datetime().nullable(),
        message,
        /** BF34b #6; null on windows stored before it. */
        category: z.enum(MAINTENANCE_CATEGORIES).nullable().default(null),
        /** ADM-08b "Started by": staff id; null on windows stored before it. */
        started_by: z.string().max(64).nullable().default(null),
      })
      .nullable(),
  })
  .superRefine((value, ctx) => {
    const s = value.scheduled;
    if (s?.eta && Date.parse(s.eta) <= Date.parse(s.start_at)) {
      ctx.addIssue({
        code: 'custom',
        path: ['scheduled', 'eta'],
        message: 'eta must be after start_at',
      });
    }
    const e = value.emergency;
    if (e?.eta && Date.parse(e.eta) <= Date.parse(e.started_at)) {
      ctx.addIssue({
        code: 'custom',
        path: ['emergency', 'eta'],
        message: 'eta must be after started_at',
      });
    }
  });

export type MaintenanceConfig = z.infer<typeof maintenanceSchema>;
export type MaintenanceMessage = z.infer<typeof message>;

export const MAINTENANCE_DEFAULTS: MaintenanceConfig = {
  banner_lead_s: null,
  scheduled: null,
  emergency: null,
};
