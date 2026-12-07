import {
  AB_HOLDOUT_VARIANT,
  type AbConfig,
  type AbExperiment,
} from '@/modules/config/keys/ab.schema';
import type { AbAssignment } from '@/modules/config/ab.service';

/**
 * BF14: LY-05 notification tests that ride an admin campaign (AB Testing
 * #19 = Notifications › Experiments EX-05 / EX-06): the campaign's `exp_id`
 * picks each Captain's copy arm from the LY-05 assignment
 * (`hash(user_id + "ly05_" + exp_id)`, sticky) instead of the campaign's own
 * `split_percent`. EX-031 / 032 (NT-001) are app-side; EX-036 / 037 have
 * their own server hooks; EX-033 / 038 are listed only: none ride a campaign.
 */
export const CAMPAIGN_EXPERIMENTS: Readonly<Record<string, string>> = {
  /** EX-05: drop push, event energy (A) vs F2P Souk angle (B). */
  'EX-034': 'NT-010',
  /** EX-06: win-back, real-news digest (A) vs rank identity (B). */
  'EX-035': 'NT-023',
};

/** Why `expId` cannot drive this campaign, or null when it can. */
export function campaignExperimentError(
  ab: AbConfig,
  expId: string,
  nt: string,
  copyVariants: string[],
): string | null {
  const wanted = CAMPAIGN_EXPERIMENTS[expId];
  if (!wanted) {
    return `${expId} is not a campaign test (AB Testing #19: EX-034 NT-010, EX-035 NT-023)`;
  }
  if (wanted !== nt) return `${expId} tests ${wanted}, not ${nt}`;
  const exp = ab.experiments.find((e) => e.exp_id === expId);
  if (!exp) return `${expId} is not in the experiment registry (ab)`;
  if (exp.layer !== 'LY-05' || exp.unit !== 'user') {
    return `${expId} must be a user-unit LY-05 test`;
  }
  const ids = exp.variants.map((v) => v.id).sort();
  const copies = [...copyVariants].sort();
  if (ids.join(',') !== copies.join(',')) {
    return `${expId} variants (${ids.join(', ')}) must match the campaign copy variants (${copies.join(', ')})`;
  }
  return null;
}

/** The control arm's id (its copy is what Captains outside the test get). */
export function controlVariantOf(exp: AbExperiment | undefined): string | null {
  return exp?.variants.find((v) => v.control)?.id ?? null;
}

/**
 * One Captain's place in an `exp_id` campaign:
 * - `arm`: in the running test → that arm's copy; exposed on the first send.
 * - `holdout`: global holdout while the test runs (AB Testing GH, "excluded
 *   from every layer incl. notifications") → nothing sent; exposed at the
 *   same point (AB #19).
 * - `control`: not in the test (ramp), paused, not running or the registry
 *   could not be read → the control copy, no exposure.
 */
export type CampaignArm =
  | { kind: 'arm'; variant: string }
  | { kind: 'holdout'; variant: typeof AB_HOLDOUT_VARIANT }
  | { kind: 'control'; variant: string };

export function campaignArmOf(
  assignment: AbAssignment | null,
  holdout: boolean,
  controlVariant: string,
): CampaignArm {
  if (assignment) return { kind: 'arm', variant: assignment.variant };
  if (holdout) return { kind: 'holdout', variant: AB_HOLDOUT_VARIANT };
  return { kind: 'control', variant: controlVariant };
}
