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
  /**
   * ADM-05 convergence (Ashish 2026-12-01 row 15): players who reach the
   * spawn ping ÷ players in the room when the announcement goes out,
   * measured per announcement. Gate 50 % (GDD), red flag under 35 %.
   * Read by the warehouse KPI only; never by the match.
   */
  convergence_gate_pct: z.number().min(1).max(100).default(50),
  convergence_red_flag_pct: z.number().min(0).max(100).default(35),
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
  convergence_gate_pct: 50,
  convergence_red_flag_pct: 35,
};

/** Rows stored before row 15 have no convergence values: read as 50 / 35. */
export function upgradeStoredCarGrab(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object') return stored;
  const s = stored as Record<string, unknown>;
  return {
    ...s,
    convergence_gate_pct: s.convergence_gate_pct ?? 50,
    convergence_red_flag_pct: s.convergence_red_flag_pct ?? 35,
  };
}
