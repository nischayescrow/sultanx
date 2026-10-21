import { BadRequestException } from '@nestjs/common';
import {
  AB_ELIM_POSITION_MULT_PARAM,
  AB_LIVE_STATES,
  AbConfig,
} from '../driftgame/config/keys/ab.schema';

/**
 * Same rule as DriftGame AbService: Elimination position multipliers may only
 * be tested in soft launch (Elimination R15). `softLaunch` comes from the
 * admin's SOFT_LAUNCH env, which must match DriftGame's.
 */
export function checkAbTransition(next: AbConfig, softLaunch: boolean): void {
  if (softLaunch) return;
  const exp = next.experiments.find(
    (e) =>
      AB_LIVE_STATES.has(e.state) &&
      e.variants.some((v) => AB_ELIM_POSITION_MULT_PARAM in v.params),
  );
  if (exp) {
    throw new BadRequestException({
      message: `${exp.exp_id}: Elimination position multipliers can only be tested in soft launch (EL-R15)`,
      code: 'AB_SOFT_LAUNCH_ONLY',
    });
  }
}
