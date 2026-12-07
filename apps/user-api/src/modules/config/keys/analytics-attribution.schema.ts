import * as z from 'zod';
import {
  isUaSource,
  type UaSource,
} from '@/modules/analytics/schemas/analytics-user.schema';

const utm = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_.-]{0,63}$/, 'lower-case utm_source, ≤ 64 chars');
const uaSource = z.custom<UaSource>((v) => isUaSource(v), {
  message: 'creator_<code> / meta / tiktok / snap / google / organic',
});

/**
 * `analytics_attribution` key (Maulik §53, Nischay Q3; Analytics › User
 * Properties, GDD 2026-11-26): the raw Play install referrer `utm_source` the
 * client sends once → user property `ua_source` (`creator_<code>` / meta /
 * tiktok / snap / google / organic). Links carry the value itself, so a raw
 * value that already is one maps to itself; the config adds aliases (exact
 * values first, then prefixes in order). Anything else is `organic`.
 */
export const analyticsAttributionSchema = z.strictObject({
  exact: z
    .record(utm, uaSource)
    .refine((m) => Object.keys(m).length <= 500, 'at most 500 values'),
  prefixes: z.array(z.strictObject({ prefix: utm, source: uaSource })).max(50),
});

export type AnalyticsAttribution = z.infer<typeof analyticsAttributionSchema>;

export const ANALYTICS_ATTRIBUTION_DEFAULTS: AnalyticsAttribution = {
  exact: {},
  prefixes: [],
};

/**
 * Raw `utm_source` → `ua_source`: config alias, else the value itself when
 * it is a `ua_source` (an unlisted, well-formed `creator_<code>` is kept,
 * Maulik §71.2), else organic, reported to `onOrganic` so the caller can log
 * it (§71.3). Empty or missing is null: nothing was reported, so `ua_source`
 * stays open (Nischay review #4).
 */
export function mapUtmSource(
  raw: string | null | undefined,
  cfg: AnalyticsAttribution,
  onOrganic?: (value: string) => void,
): UaSource | null {
  const v = (raw ?? '').trim().toLowerCase();
  if (!v) return null;
  const hit = cfg.exact[v];
  if (hit) return hit;
  for (const p of cfg.prefixes) if (v.startsWith(p.prefix)) return p.source;
  if (isUaSource(v)) return v;
  onOrganic?.(v);
  return 'organic';
}
