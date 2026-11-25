import * as z from 'zod';
import { UA_SOURCES } from '@/modules/analytics/schemas/analytics-user.schema';

const utm = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_.-]{0,63}$/, 'lower-case utm_source, ≤ 64 chars');
const uaSource = z.enum(UA_SOURCES);

/**
 * `analytics_attribution` key (Maulik §53, Nischay Q3): the raw Play install
 * referrer `utm_source` the client sends once → user property `ua_source`
 * (creator_x / meta / organic). Exact values first, then prefixes in order;
 * anything else is `organic`. The creator_x link format is still open
 * (Ashish §39), so the creator rules are config, not code.
 */
export const analyticsAttributionSchema = z.strictObject({
  exact: z
    .record(utm, uaSource)
    .refine((m) => Object.keys(m).length <= 500, 'at most 500 values'),
  prefixes: z.array(z.strictObject({ prefix: utm, source: uaSource })).max(50),
});

export type AnalyticsAttribution = z.infer<typeof analyticsAttributionSchema>;

export const ANALYTICS_ATTRIBUTION_DEFAULTS: AnalyticsAttribution = {
  exact: { creator_x: 'creator_x', meta: 'meta', organic: 'organic' },
  prefixes: [],
};

/**
 * Raw `utm_source` → `ua_source` (unknown → organic). Empty or missing is
 * null: nothing was reported, so `ua_source` stays open (Nischay review #4).
 */
export function mapUtmSource(
  raw: string | null | undefined,
  cfg: AnalyticsAttribution,
): (typeof UA_SOURCES)[number] | null {
  const v = (raw ?? '').trim().toLowerCase();
  if (!v) return null;
  const hit = cfg.exact[v];
  if (hit) return hit;
  for (const p of cfg.prefixes) if (v.startsWith(p.prefix)) return p.source;
  return 'organic';
}
