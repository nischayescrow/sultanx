// Copied from DriftGame backend/src/modules/config/keys/club.schema.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import * as z from 'zod';

/**
 * `club_car_grab` key: Car Grab & Swap (LC Car Grab sheet, DC-R19–R23) as
 * amended by Handoff #10 (every 4th micro-challenge slot, range 3–5).
 * Editable by ADMIN and LIVE_OPS.
 */
export const carGrabSchema = z.strictObject({
  /** Ordered promoted themed cars; each Grab takes the next and cycles. */
  car_stack: z
    .array(z.string().regex(/^CAR-\d{3}$/, 'expected CAR-###'))
    .max(100),
  /** Every Nth micro-challenge slot is a Grab. */
  grab_slot_frequency: z.number().int().min(3).max(5),
  announce_lead_s: z.number().int().min(0).max(300),
  /** Below this a slot runs a normal challenge. Public rooms only. */
  min_room_players: z.number().int().min(1).max(8),
  /** DC-R23: previous winner starts 10 s late. */
  winner_delay_enabled: z.boolean(),
  consolation_reward_enabled: z.boolean(),
  /** Tied to the Live Events calendar; null = no window limit. */
  active_window: z
    .strictObject({ from: z.iso.datetime(), to: z.iso.datetime() })
    .refine((w) => Date.parse(w.from) < Date.parse(w.to), {
      message: 'active_window.from must be before to',
    })
    .nullable(),
});

export type CarGrabConfig = z.infer<typeof carGrabSchema>;

export const CAR_GRAB_DEFAULTS: CarGrabConfig = {
  car_stack: [],
  grab_slot_frequency: 4,
  announce_lead_s: 30,
  min_room_players: 4,
  winner_delay_enabled: false,
  consolation_reward_enabled: false,
  active_window: null,
};
