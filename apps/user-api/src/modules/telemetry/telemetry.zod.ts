import * as z from 'zod';
import { ULID_PATTERN } from '@/common/ids/ulid';
import { SAMPLE_KEYS } from '@/modules/scoring/scoring.types';

/**
 * Zod mirror of the contract `TelemetryBatch` (contract/sultanx-match.v1.schema.json).
 * `telemetry.zod.spec.ts` checks it field by field against the JSON schema.
 */
const int = z.number().int();
const slot = int.min(0).max(7);
const tick = int.min(0);
const arr = (item: z.ZodNumber) => z.array(item).max(100);

export const samplesSchema = z.strictObject({
  px: arr(int),
  py: arr(int),
  pz: arr(int),
  vx: arr(int),
  vy: arr(int),
  vz: arr(int),
  yaw: arr(int.min(0).max(35999)),
  spd: arr(int.min(0).max(6000)),
  slip: arr(int.min(0).max(1800)),
  fl: arr(int.min(0).max(127)),
  thr: arr(int.min(0).max(100)),
  brk: arr(int.min(0).max(100)),
  str: arr(int.min(-100).max(100)),
  hb: arr(int.min(0).max(1)),
});

export const telemetryEventSchema = z.strictObject({
  tick,
  type: z.enum(['collision', 'respawn', 'car_change', 'pause', 'resume']),
  other_slot: slot.optional(),
  impulse: int.min(0).optional(),
  car_instance_id: z
    .string()
    .regex(/^CAR-[0-9]{3}$/)
    .optional(),
});

export const observationSchema = z.strictObject({
  tick,
  slot,
  px: int,
  pz: int,
  yaw: int.min(0).max(35999),
});

/** Contract shape only (what the JSON schema can express). */
export const telemetryBatchShape = z.strictObject({
  v: z.literal(1),
  match_id: z.string().regex(/^[a-f0-9]{24}$/),
  ticket_id: z.string().regex(ULID_PATTERN),
  slot,
  seq: int.min(0),
  tick_start: tick,
  tick_count: int.min(1).max(100),
  prev_hash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
  samples: samplesSchema,
  events: z.array(telemetryEventSchema).max(200).optional(),
  observed: z.array(observationSchema).max(400).optional(),
  hud: z
    .strictObject({
      points_total: int.min(0),
      window_points: int.min(0).optional(),
    })
    .optional(),
  sig: z.string().min(1),
});

/**
 * Batch as the server accepts it: the contract shape plus the rules the JSON
 * schema states in prose — every sample array has `tick_count` entries, and
 * events/observations fall inside the batch's ticks.
 */
export const telemetryBatchSchema = telemetryBatchShape.superRefine(
  (batch, ctx) => {
    for (const key of SAMPLE_KEYS) {
      if (batch.samples[key].length !== batch.tick_count) {
        ctx.addIssue({
          code: 'custom',
          path: ['samples', key],
          message: `must have tick_count (${batch.tick_count}) entries`,
        });
      }
    }
    const end = batch.tick_start + batch.tick_count;
    const inBatch = (t: number) => t >= batch.tick_start && t < end;
    batch.events?.forEach((event, i) => {
      if (!inBatch(event.tick)) {
        ctx.addIssue({
          code: 'custom',
          path: ['events', i, 'tick'],
          message: 'outside the batch ticks',
        });
      }
    });
    batch.observed?.forEach((obs, i) => {
      if (!inBatch(obs.tick) || obs.slot === batch.slot) {
        ctx.addIssue({
          code: 'custom',
          path: ['observed', i],
          message: 'outside the batch ticks or observes its own slot',
        });
      }
    });
  },
);

export type TelemetryBatch = z.infer<typeof telemetryBatchSchema>;
export type TelemetryEvent = z.infer<typeof telemetryEventSchema>;
export type Observation = z.infer<typeof observationSchema>;
