/*
 * No imports on purpose: the unit test for this file is part of the Node
 * TypeScript project (`tsconfig.node.json`), which must not reach `lib/api.ts`.
 * The shapes below are what `AbGovList` (governance.ts) already satisfies.
 */

type VariantName = { id: string; name: string; notes: string };

/** What the Builder and the Review page show for a test: its spec, spec gaps and variant names. */
export type SpecView<S> = {
  spec: S | null;
  variants: VariantName[];
  /** Names of what the spec still lacks (the game computes it). */
  gaps: string[];
  /** False for a test that is only in a draft of `ab`: the live registry has no row for it. */
  live: boolean;
};

/** The part of the governance list this file reads (`AbGovList` with `S` = `AbSpec`). */
type GovLike<S> = {
  experiments: { exp_id: string; spec: S | null; spec_gaps: string[]; variants: VariantName[] }[];
  unregistered_specs: { exp_id: string; spec: S | null; spec_gaps?: string[]; variants?: VariantName[] }[];
};

/**
 * The saved spec and variant names of one test. A test in the live registry
 * comes from its governance row; a test that is only in a draft of `ab` comes
 * from `unregistered_specs`, so the Builder and Review do not open empty after
 * a reload. Null when nothing is stored for it (or the list is not loaded).
 */
export const specViewOf = <S>(gov: GovLike<S> | null, expId: string): SpecView<S> | null => {
  if (!gov) return null;
  const row = gov.experiments.find((e) => e.exp_id === expId);
  if (row) return { spec: row.spec, variants: row.variants, gaps: row.spec_gaps, live: true };
  const draft = gov.unregistered_specs.find((e) => e.exp_id === expId);
  if (!draft) return null;
  return { spec: draft.spec, variants: draft.variants ?? [], gaps: draft.spec_gaps ?? [], live: false };
};

/** Variant id → saved name and notes, for the Builder's variant rows. */
export const variantNames = <S>(view: SpecView<S> | null): Record<string, { name: string; notes: string }> =>
  Object.fromEntries((view?.variants ?? []).map((v) => [v.id, { name: v.name, notes: v.notes }]));
