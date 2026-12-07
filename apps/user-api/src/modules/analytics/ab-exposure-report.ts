import {
  AB_HOLDOUT_VARIANT,
  type AbConfig,
} from '@/modules/config/keys/ab.schema';

/**
 * ADM-33 / ADM-35 (M26): exposure counts per experiment arm and the SRM
 * check, from the server's own EV-039 rows (`analytics_users.exposures`).
 * Metric results need GA4 / BigQuery and are not here (Maulik M3).
 */

/** AB Testing › Rules / Q-A02: SRM p < 0.001 invalidates a test. */
export const AB_SRM_P_FAIL = 0.001;
/** BF16 (Maulik §84): EX-013 exposure flag for a store-country mismatch at purchase. */
export const EX013_COUNTRY_MISMATCH = 'country_mismatch';
/** BF16 (Maulik §84): one alert above this share of EX-013 buyers (%). */
export const EX013_MISMATCH_ALERT_PCT = 2;

/** EX-013 store-country check shown in the A/B monitor (Maulik §84). */
export interface CountryCheck {
  /** EX-013-exposed Captains who bought a subscription. */
  buyers: number;
  /** Of them, flagged `country_mismatch` (left out of the analysis). */
  mismatched: number;
  /** mismatched / buyers x 100, 2 decimals (0 with no buyers). */
  pct: number;
  /** pct above EX013_MISMATCH_ALERT_PCT. */
  alert: boolean;
}

/** True when the mismatch share is above 2 % of EX-013 buyers. */
export function ex013MismatchAlert(c: {
  buyers: number;
  flagged: number;
}): boolean {
  return c.buyers > 0 && c.flagged * 100 > EX013_MISMATCH_ALERT_PCT * c.buyers;
}

/** The monitor's EX-013 store-country check from the raw counts. */
export function countryCheckOf(c: {
  buyers: number;
  flagged: number;
}): CountryCheck {
  return {
    buyers: c.buyers,
    mismatched: c.flagged,
    pct: c.buyers > 0 ? Math.round((c.flagged * 10_000) / c.buyers) / 100 : 0,
    alert: ex013MismatchAlert(c),
  };
}

/** Days in the "exposed per day" series. */
export const AB_EXPOSURE_DAYS = 7;

export interface SrmResult {
  chi_sq: number;
  df: number;
  p: number;
  fail: boolean;
}

export interface ExposureVariantRow {
  id: string;
  control: boolean;
  weight_bp: number;
  exposed: number;
  /** Exposures per UTC day, oldest first, aligned with the report's `days`. */
  daily: number[];
}

export interface ExposureExperimentRow {
  exp_id: string;
  variants: ExposureVariantRow[];
  /** Global holdout Captains exposed at the same point (variant `holdout`). */
  holdout: number;
  /** Arms only (holdout not counted). */
  total: number;
  srm: SrmResult | null;
  /** EX-013 only (Maulik §84): store-country mismatches at purchase. */
  country_check?: CountryCheck;
}

export interface ExposureReport {
  days: string[];
  experiments: ExposureExperimentRow[];
}

/** One aggregated count: total, or per UTC day when `day` is set. */
export interface ExposureCount {
  expId: string;
  variant: string;
  day?: string;
  n: number;
}

/** ln Γ(x), Lanczos (g = 7, n = 9). */
function lnGamma(x: number): number {
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (x < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  }
  const y = x - 1;
  let a = c[0];
  const t = y + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (y + i);
  return (
    0.5 * Math.log(2 * Math.PI) + (y + 0.5) * Math.log(t) - t + Math.log(a)
  );
}

/** Regularised upper incomplete gamma Q(s, x) (series / continued fraction). */
export function gammaQ(s: number, x: number): number {
  if (x <= 0) return 1;
  const lead = -x + s * Math.log(x) - lnGamma(s);
  if (x < s + 1) {
    let sum = 1 / s;
    let term = sum;
    for (let n = 1; n < 500; n++) {
      term *= x / (s + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-15) break;
    }
    return Math.max(0, 1 - sum * Math.exp(lead));
  }
  const tiny = 1e-300;
  let b = x + 1 - s;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - s);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-15) break;
  }
  return Math.min(1, Math.exp(lead) * h);
}

/**
 * Chi-square goodness of fit of the observed arm counts against the
 * configured weights (Q-A02; with equal weights this is the GDD's N/k
 * expectation). Null when there is nothing to test.
 */
export function srmTest(
  observed: number[],
  weights: number[],
): SrmResult | null {
  const total = observed.reduce((a, b) => a + b, 0);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const arms = weights.filter((w) => w > 0).length;
  if (total === 0 || weightSum <= 0 || arms < 2) return null;
  let chi = 0;
  observed.forEach((o, i) => {
    const expected = (total * weights[i]) / weightSum;
    if (expected > 0) chi += (o - expected) ** 2 / expected;
  });
  const df = arms - 1;
  const p = gammaQ(df / 2, chi / 2);
  return { chi_sq: chi, df, p, fail: p < AB_SRM_P_FAIL };
}

/** The last `count` UTC days up to and including `now`, oldest first. */
export function exposureDays(now: Date, count = AB_EXPOSURE_DAYS): string[] {
  const end = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return Array.from({ length: count }, (_, i) =>
    new Date(end - (count - 1 - i) * 86_400_000).toISOString().slice(0, 10),
  );
}

/** One row per registry experiment, in registry order. */
export function buildExposureReport(
  ab: AbConfig,
  totals: ExposureCount[],
  daily: ExposureCount[],
  days: string[],
): ExposureReport {
  const key = (e: string, v: string) => `${e}\u0000${v}`;
  const totalBy = new Map(totals.map((t) => [key(t.expId, t.variant), t.n]));
  const dailyBy = new Map(
    daily.map((d) => [`${key(d.expId, d.variant)}\u0000${d.day}`, d.n]),
  );
  const experiments = ab.experiments.map((exp) => {
    const variants = exp.variants.map((v) => ({
      id: v.id,
      control: v.control,
      weight_bp: v.weight_bp,
      exposed: totalBy.get(key(exp.exp_id, v.id)) ?? 0,
      daily: days.map(
        (day) => dailyBy.get(`${key(exp.exp_id, v.id)}\u0000${day}`) ?? 0,
      ),
    }));
    const total = variants.reduce((a, v) => a + v.exposed, 0);
    return {
      exp_id: exp.exp_id,
      variants,
      holdout: totalBy.get(key(exp.exp_id, AB_HOLDOUT_VARIANT)) ?? 0,
      total,
      srm: srmTest(
        variants.map((v) => v.exposed),
        variants.map((v) => v.weight_bp),
      ),
    };
  });
  return { days, experiments };
}
