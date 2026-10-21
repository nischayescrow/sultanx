// Copied from DriftGame backend/src/modules/config/keys/scoring.schema.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import * as z from 'zod';
import { TICK_HZ } from '../../scoring/scoring.types';

const intBand = z.strictObject({
  lo: z.number().int().min(0),
  hi: z.number().int().nullable(),
  value: z.number().int().min(0),
});

/** Bands must start at 0, be contiguous and end open (hi null) or at `max`. */
function contiguousBands(max: number | null) {
  return (bands: z.infer<typeof intBand>[], ctx: z.RefinementCtx) => {
    let expectLo = 0;
    bands.forEach((band, i) => {
      if (band.lo !== expectLo) {
        ctx.addIssue({
          code: 'custom',
          path: [i, 'lo'],
          message: `band must start at ${expectLo}`,
        });
      }
      const last = i === bands.length - 1;
      if (band.hi === null) {
        if (!last) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'hi'],
            message: 'only the last band can be open-ended',
          });
        }
        return;
      }
      if (band.hi < band.lo) {
        ctx.addIssue({ code: 'custom', path: [i, 'hi'], message: 'hi < lo' });
      }
      if (last && max !== null && band.hi !== max) {
        ctx.addIssue({
          code: 'custom',
          path: [i, 'hi'],
          message: `last band must end at ${max}`,
        });
      }
      expectLo = band.hi + 1;
    });
  };
}

/**
 * `scoring` key: drift scoring constants (Drift_Scoring_System_Final, Handoff #8).
 * Design-gated (LC-R2). Same shape as `contract/scoring.v1.json`.
 */
export const scoringSchema = z.strictObject({
  v: z.number().int().min(1),
  // Fixed by the telemetry contract (20 Hz ticks).
  tick_hz: z.number().int().min(TICK_HZ).max(TICK_HZ),
  speed_points: z.array(intBand).min(1).superRefine(contiguousBands(null)),
  angle_mult_x2: z.array(intBand).min(1).superRefine(contiguousBands(1800)),
  break_below_slip_ddeg: z.number().int().min(0).max(1800),
  break_below_speed_dkmh: z.number().int().min(0),
  break_above_slip_ddeg: z.number().int().min(0).max(1800).nullable(),
  break_flags: z.number().int().min(0).max(127),
});
