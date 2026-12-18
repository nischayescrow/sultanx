import type { AbGovList, AbSpec } from "./governance";

/** What the Builder and the Review page show for a test: its spec, spec gaps and variant names. */
export type SpecView = {
  spec: AbSpec | null;
  variants: { id: string; name: string; notes: string }[];
  /** Names of what the spec still lacks (the game computes it). */
  gaps: string[];
  /** False for a test that is only in a draft of `ab`: the live registry has no row for it. */
  live: boolean;
};

/**
 * The saved spec and variant names of one test. A test in the live registry
 * comes from its governance row; a test that is only in a draft of `ab` comes
 * from `unregistered_specs`, so the Builder and Review do not open empty after
 * a reload. Null when nothing is stored for it (or the list is not loaded).
 */
export const specViewOf = (gov: AbGovList | null, expId: string): SpecView | null => {
  if (!gov) return null;
  const row = gov.experiments.find((e) => e.exp_id === expId);
  if (row) return { spec: row.spec, variants: row.variants, gaps: row.spec_gaps, live: true };
  const draft = gov.unregistered_specs.find((e) => e.exp_id === expId);
  if (!draft) return null;
  return { spec: draft.spec, variants: draft.variants ?? [], gaps: draft.spec_gaps ?? [], live: false };
};

/** Variant id → saved name and notes, for the Builder's variant rows. */
export const variantNames = (view: SpecView | null): Record<string, { name: string; notes: string }> =>
  Object.fromEntries((view?.variants ?? []).map((v) => [v.id, { name: v.name, notes: v.notes }]));
