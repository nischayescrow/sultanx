export const GUARDRAIL_CATEGORIES = [
  'Economy',
  'Progression',
  'LiveOps',
  'Social',
  'Monetization',
] as const;

export type GuardrailCategory = (typeof GUARDRAIL_CATEGORIES)[number];

export type CategoryFlags = Record<GuardrailCategory, boolean>;

export const defaultCategoryFlags = (): CategoryFlags => ({
  Economy: true,
  Progression: true,
  LiveOps: true,
  Social: true,
  Monetization: true,
});

/** System stays on. Gameplay and Re-engagement have no switch. */
export const guardrailCategory = (
  catalogCategory: string | null | undefined,
): GuardrailCategory | null => {
  if (catalogCategory === 'Social' || catalogCategory === 'Social/Status') {
    return 'Social';
  }
  if (
    catalogCategory &&
    (GUARDRAIL_CATEGORIES as readonly string[]).includes(catalogCategory)
  ) {
    return catalogCategory as GuardrailCategory;
  }
  return null;
};
