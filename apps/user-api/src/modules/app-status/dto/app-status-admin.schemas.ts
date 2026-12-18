import * as z from 'zod';
import { BadRequestException } from '@nestjs/common';
import { localizedText } from '@/modules/config/keys/localized-text';
import {
  bannerLeadValue,
  MAINTENANCE_CATEGORIES,
} from '@/modules/config/keys/maintenance.schema';

const build = z.number().int().min(1).max(2_000_000_000);
const storeUrl = z
  .string()
  .max(500)
  .regex(/^https:\/\/\S+$/, 'expected an https URL')
  .nullable();
/** `ar` optional until Phase 2. */
const message = localizedText(500);
/**
 * Why the change was made; stored on the audit row (MV-R14). Optional: an
 * empty or blank box counts as no reason (BF68 item 5; it used to be a 400).
 */
const reason = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((value) => value || undefined);

/** `PATCH /config/admin/version-policy`: fields to change; MSV may jump at once (MV-R10). */
export const versionPolicyPatchBody = z
  .strictObject({
    msv: build.nullable().optional(),
    recommended: build.nullable().optional(),
    latest: build.nullable().optional(),
    store_urls: z
      .strictObject({ android: storeUrl.optional(), ios: storeUrl.optional() })
      .optional(),
    reason,
  })
  .refine(
    (b) =>
      b.msv !== undefined ||
      b.recommended !== undefined ||
      b.latest !== undefined ||
      b.store_urls !== undefined,
    'nothing to change',
  );

/** `POST /config/admin/version-policy/releases`: a build went live in the stores. */
export const releaseBody = z.strictObject({
  build,
  /** Defaults to now. */
  released_at: z.iso.datetime().optional(),
  reason,
});

/** `POST /config/admin/maintenance/schedule` (MV-R1, R3). */
export const scheduleBody = z.strictObject({
  start_at: z.iso.datetime(),
  eta: z.iso.datetime().nullable().optional(),
  message,
  /**
   * Banner lead time in seconds, 300 to 3600 (1 hour before, never earlier:
   * BF80). null or above 3600 (an admin build from before BF80) = 3600; left
   * out = unchanged.
   */
  banner_lead_s: bannerLeadValue.optional(),
  reason,
});

/** `POST /config/admin/maintenance/emergency` (MV-R2). */
export const emergencyBody = z.strictObject({
  eta: z.iso.datetime().nullable().optional(),
  message,
  /** ADM-08b category chip (BF34b #6). Optional for older admin builds. */
  category: z.enum(MAINTENANCE_CATEGORIES).nullable().optional(),
  reason,
});

/** `POST /config/admin/maintenance/end`, `DELETE /config/admin/maintenance/schedule`. */
export const reasonBody = z.strictObject({ reason }).optional();

export type VersionPolicyPatchBody = z.infer<typeof versionPolicyPatchBody>;
export type ReleaseBody = z.infer<typeof releaseBody>;
export type ScheduleBody = z.infer<typeof scheduleBody>;
export type EmergencyBody = z.infer<typeof emergencyBody>;

/** Parses a request body with a zod schema; 400 with the issues otherwise. */
export function parseBody<S extends z.ZodType>(
  schema: S,
  body: unknown,
): z.infer<S> {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new BadRequestException({
      message: 'Invalid request body',
      code: 'INVALID_BODY',
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return result.data;
}
