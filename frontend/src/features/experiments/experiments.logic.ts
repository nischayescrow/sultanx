import {
  AB_BUCKETS,
  AB_EXCLUSIVE,
  AB_LAYER_MAX,
  AB_LISTED_ONLY,
  AB_LIVE,
  type AbConfig,
  type AbExperiment,
  type AbLayer,
  type AbRiskTier,
  type AbState,
  type CollisionIssue,
} from "./experiments.type";

export const STATE_LABEL: Record<AbState, string> = {
  draft: "Draft",
  review: "In review",
  approved: "Approved",
  running: "Running",
  paused: "Paused",
  concluded: "Concluded",
  rolled_out: "Rolled out",
};

export const STATE_COLOR: Record<AbState, "default" | "info" | "success" | "warning"> = {
  draft: "default",
  review: "info",
  approved: "info",
  running: "success",
  paused: "warning",
  concluded: "default",
  rolled_out: "default",
};

export const TIER_LABEL: Record<AbRiskTier, string> = { low: "Low", medium: "Medium", high: "High" };
export const tierLabel = (tier: AbRiskTier | null) => (tier ? TIER_LABEL[tier] : "Not set");

export const isLive = (exp: AbExperiment) => AB_LIVE.has(exp.state);

/** Buckets as a percentage string ("40%", "2.5%"). */
export const pct = (bp: number) => `${Math.round(bp) / 100}%`;

/** Next free `EX-###` (above the highest in the registry, and above the GDD list of 38). */
export const nextExpId = (experiments: AbExperiment[]) => {
  const top = experiments.reduce((max, e) => Math.max(max, Number(e.exp_id.slice(3)) || 0), 38);
  return `EX-${String(top + 1).padStart(3, "0")}`;
};

export const sortExperiments = (experiments: AbExperiment[]) =>
  [...experiments].sort((a, b) => a.exp_id.localeCompare(b.exp_id));

export const inState = (ab: AbConfig, ...states: AbState[]) =>
  sortExperiments(ab.experiments.filter((e) => states.includes(e.state)));

export const paramsOf = (exp: AbExperiment) => [...new Set(exp.variants.flatMap((v) => Object.keys(v.params)))];

/**
 * Client-side mirror of the registry rules, only to show problems early
 * (DriftGame validates every write): listed-only, traffic cap, layer
 * exclusivity and one live owner per param. `live` = check `exp` as if it ran.
 */
export const collisionCheck = (exp: AbExperiment, all: AbExperiment[]): CollisionIssue[] => {
  const issues: CollisionIssue[] = [];
  const others = all.filter((e) => e.exp_id !== exp.exp_id);
  const max = AB_LAYER_MAX[exp.layer];
  if (AB_LISTED_ONLY.has(exp.exp_id)) {
    issues.push({ level: "error", text: `${exp.exp_id} is listed only and never runs (AB Testing #19).` });
  }
  // A switchback covers its countries / mode queues whole: the game applies no traffic cap to it.
  if (!isSwitchback(exp) && exp.traffic_bp > max) {
    issues.push({
      level: "error",
      text: `${exp.layer} allows at most ${pct(max)} of traffic per test; this one asks for ${pct(exp.traffic_bp)}.`,
    });
  }
  // A clash blocks a live test; a test not live yet is only queued behind it.
  const clash = isLive(exp) ? "error" : "warning";
  if (AB_EXCLUSIVE.has(exp.layer)) {
    const live = others.find((e) => e.layer === exp.layer && isLive(e));
    if (live) {
      issues.push({
        level: clash,
        text: isLive(exp)
          ? `${exp.layer} runs one test at a time: ${live.exp_id} is live.`
          : `${exp.layer} runs one test at a time: ${exp.exp_id} is queued after ${live.exp_id}.`,
      });
    }
  }
  for (const param of paramsOf(exp)) {
    const owner = others.find((e) => isLive(e) && paramsOf(e).includes(param));
    if (owner) {
      issues.push({
        level: clash,
        text: isLive(exp)
          ? `Param ${param} is already tested by ${owner.exp_id}.`
          : `Param ${param} is tested by ${owner.exp_id}; ${exp.exp_id} can start only after it ends.`,
      });
    }
  }
  const weights = exp.variants.reduce((sum, v) => sum + v.weight_bp, 0);
  if (weights !== AB_BUCKETS) {
    issues.push({ level: "error", text: `Variant weights add up to ${pct(weights)}; they must add up to 100%.` });
  }
  if (exp.variants.filter((v) => v.control).length !== 1) {
    issues.push({ level: "error", text: "Exactly one variant must be the control." });
  }
  if (new Set(exp.variants.map((v) => v.id)).size !== exp.variants.length) {
    issues.push({ level: "error", text: "Variant ids must be unique." });
  }
  if (exp.variants.some((v) => v.control && Object.keys(v.params).length > 0)) {
    issues.push({ level: "error", text: "The control serves the live config and has no params." });
  }
  if (paramsOf(exp).length === 0) {
    issues.push({ level: "warning", text: "No variant sets a param yet, so the test changes nothing." });
  }
  return issues;
};

/** Used share of a layer: traffic of its running or paused tests ÷ the layer's max per test, in %. */
export const layerUsed = (layer: AbLayer, experiments: AbExperiment[]) => {
  const traffic = experiments.filter((e) => e.layer === layer && isLive(e)).reduce((sum, e) => sum + e.traffic_bp, 0);
  return Math.round((traffic / AB_LAYER_MAX[layer]) * 1000) / 10;
};

/** GDD ramp stages: 1 → 10 → 50 → 100 % of the layer's max; High tier 5 → 20 → 40 % absolute (capped at the max). */
export const rampStages = (exp: Pick<AbExperiment, "layer" | "risk_tier">): number[] => {
  const max = AB_LAYER_MAX[exp.layer];
  const stages =
    exp.risk_tier === "high"
      ? [500, 2000, 4000].map((bp) => Math.min(bp, max))
      : [0.01, 0.1, 0.5, 1].map((share) => Math.round(max * share));
  return [...new Set(stages)];
};

/** A country × drop or mode-queue switchback (BF26): it has no traffic ramp. */
export const isSwitchback = (exp: Pick<AbExperiment, "unit">) => exp.unit === "queue" || exp.unit === "country_drop";

export const nextRamp = (exp: AbExperiment): number | null =>
  isSwitchback(exp) ? null : (rampStages(exp).find((bp) => bp > exp.traffic_bp) ?? null);

/** Replaces one experiment (or appends it) in a copy of the registry. */
export const withExperiment = (ab: AbConfig, next: AbExperiment): AbConfig => {
  const found = ab.experiments.some((e) => e.exp_id === next.exp_id);
  return {
    experiments: found ? ab.experiments.map((e) => (e.exp_id === next.exp_id ? next : e)) : [...ab.experiments, next],
  };
};

export const emptyExperiment = (expId: string): AbExperiment => ({
  exp_id: expId,
  name: "",
  layer: "LY-04",
  unit: "user",
  state: "draft",
  risk_tier: null,
  traffic_bp: 1000,
  variants: [
    { id: "A", control: true, weight_bp: 5000, params: {} },
    { id: "B", control: false, weight_bp: 5000, params: {} },
  ],
});
