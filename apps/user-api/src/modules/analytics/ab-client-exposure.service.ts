import { BadRequestException, Injectable } from '@nestjs/common';
import { AbService } from '@/modules/config/ab.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import {
  AB_CLIENT_NAMESPACE,
  type AbExperiment,
} from '@/modules/config/keys/ab.schema';
import { AnalyticsExposureService } from './analytics-exposure.service';
import { abGroupOf } from './analytics-identity.service';
import { AnalyticsUserRepository } from './repositories/analytics-user.repository';

/** One Captain's EV-039 exposures (oldest first) and `ab_group`. */
export interface AbClientExposures {
  exposures: { exp_id: string; variant: string }[];
  ab_group: string | null;
}

export interface AbClientExposureResult extends AbClientExposures {
  exp_id: string;
  /** The arm this Captain was exposed to; null = not in the test (control, no exposure). */
  variant: string | null;
  /** True only when this call logged the exposure (EV-039 fires once). */
  exposed: boolean;
}

/**
 * A user-unit experiment whose arms only change `client.*` params: its
 * exposure point is on the device (FTUE steps, A/B Specs EX-001 / EX-002), so
 * the client reports it. Any server param keeps the exposure on the server.
 */
export function isClientExperiment(exp: AbExperiment): boolean {
  const paths = exp.variants.flatMap((v) => Object.keys(v.params));
  return (
    exp.unit === 'user' &&
    paths.length > 0 &&
    paths.every((p) => p.startsWith(`${AB_CLIENT_NAMESPACE}.`))
  );
}

/**
 * BF26: EV-039 for client exposure points (A/B API `/v1/exp/exposure`,
 * server-verified). The client names only the experiment; the server looks
 * up the Captain's sticky arm, applies the once-rule and the holdout, and
 * returns the new `ab_group` for the user property. The client never picks
 * or reports a variant.
 */
@Injectable()
export class AbClientExposureService {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly ab: AbService,
    private readonly exposures: AnalyticsExposureService,
    private readonly repo: AnalyticsUserRepository,
  ) {}

  async list(userId: string): Promise<AbClientExposures> {
    const row = await this.repo.find(userId);
    const rows = row?.exposures ?? [];
    return {
      exposures: rows.map((e) => ({ exp_id: e.expId, variant: e.variant })),
      ab_group: abGroupOf(rows),
    };
  }

  async expose(userId: string, expId: string): Promise<AbClientExposureResult> {
    const ab = await this.config.get('ab');
    const exp = ab.experiments.find((e) => e.exp_id === expId);
    if (!exp || !isClientExperiment(exp)) {
      throw new BadRequestException({
        message: `${expId} is not a client-exposed experiment`,
        code: 'AB_NOT_CLIENT_EXPOSED',
      });
    }
    let variant: string | null = null;
    const arm = await this.ab.experimentFor(userId, expId);
    if (arm) variant = arm.variant;
    else if (await this.ab.holdoutFor(userId, expId)) variant = 'holdout';

    const exposed =
      variant !== null &&
      (await this.exposures.exposeOnce(userId, expId, variant));
    const all = await this.list(userId);
    // A repeat call reports the arm stored with the first exposure.
    const first = all.exposures.find((e) => e.exp_id === expId);
    return {
      exp_id: expId,
      variant: first?.variant ?? variant,
      exposed,
      ...all,
    };
  }
}
