// Copied from DriftGame backend/src/modules/config/keys/version-policy.schema.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import * as z from 'zod';

/**
 * Client build number (P8.2.3.1, Q-P2-14): the integer versionCode. Android
 * and iOS share one sequence (the client bakes iOS Build = Android
 * bundleVersionCode), so one threshold covers both platforms.
 */
const build = z.number().int().min(1).max(2_000_000_000);

const storeUrl = z
  .string()
  .max(500)
  .regex(/^https:\/\/\S+$/, 'expected an https URL')
  .nullable();

/** Days after release when a build becomes the MSV (MV-R10). */
export const MSV_GRACE_DAYS = 14;

/**
 * `version_policy` key (MV-R6–R10): one policy evaluated for any build, so no
 * row per build is needed.
 *
 * - `msv`: builds below it are hard-blocked (APP-03). Admin may raise it at
 *   once for security or economy fixes.
 * - `recommended`: builds below it (but ≥ msv) get the soft nudge (APP-04).
 * - `latest`: live store build, informational.
 * - `releases`: shipped builds; each becomes the MSV `MSV_GRACE_DAYS` after
 *   `released_at` (job `version-policy-task`).
 */
export const versionPolicySchema = z
  .strictObject({
    msv: build.nullable(),
    recommended: build.nullable(),
    latest: build.nullable(),
    store_urls: z.strictObject({ android: storeUrl, ios: storeUrl }),
    releases: z
      .array(
        z.strictObject({
          build,
          released_at: z.iso.datetime(),
        }),
      )
      .max(500),
  })
  .superRefine((value, ctx) => {
    const order: Array<['msv' | 'recommended' | 'latest', number | null]> = [
      ['msv', value.msv],
      ['recommended', value.recommended],
      ['latest', value.latest],
    ];
    for (let i = 0; i < order.length; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const [lowName, low] = order[i];
        const [highName, high] = order[j];
        if (low !== null && high !== null && low > high) {
          ctx.addIssue({
            code: 'custom',
            path: [lowName],
            message: `${lowName} must be ≤ ${highName}`,
          });
        }
      }
    }
    const seen = new Set<number>();
    value.releases.forEach((release, index) => {
      if (seen.has(release.build)) {
        ctx.addIssue({
          code: 'custom',
          path: ['releases', index, 'build'],
          message: `release ${release.build} is listed twice`,
        });
      }
      seen.add(release.build);
    });
  });

export type VersionPolicyConfig = z.infer<typeof versionPolicySchema>;

/** Nothing is blocked or nudged until a policy is set. */
export const VERSION_POLICY_DEFAULTS: VersionPolicyConfig = {
  msv: null,
  recommended: null,
  latest: null,
  store_urls: { android: null, ios: null },
  releases: [],
};
