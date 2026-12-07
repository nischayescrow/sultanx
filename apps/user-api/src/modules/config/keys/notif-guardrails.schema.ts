import * as z from 'zod';

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM (24 h)');

/**
 * `notif_guardrails` key (Notifications Architecture "Remote config flags":
 * cap values and quiet-hour bounds; ADM-29). The GDD values are the upper
 * bounds: the panel may tighten a cap, never loosen it (Campaign Builder:
 * "Cannot exceed guardrails"). ADMIN only, reason required.
 * The kill switch flags are the `notif` key; the Ramadan dates live in the
 * shared live-ops calendar (`calendar_windows`). The Ramadan send window,
 * dedupe windows and the priority slot are fixed GDD rules (`notif-policy`).
 */
export const notifGuardrailsSchema = z.strictObject({
  /** Marketing-class pushes per Captain per local day (GDD 2). */
  daily_cap: z.number().int().min(0).max(2),
  /** Per local week, Monday start (GDD 6). */
  weekly_cap: z.number().int().min(0).max(6),
  /** SG-16 notification-fatigued Captains (GDD 4). */
  weekly_cap_fatigued: z.number().int().min(0).max(4),
  /** Only in a week with both a drop and the season end (GDD 8). */
  weekly_cap_overlap: z.number().int().min(0).max(8),
  /** No push lands in this local window (GDD 23:00–09:00). */
  quiet_hours: z
    .strictObject({ start: clock, end: clock })
    .refine((w) => w.start !== w.end, 'start and end must differ'),
  /**
   * Hours after a campaign's push in which a push / category turn-off counts
   * against it (ADM-25 monitor, KPI "Category opt-out rate"). 24 h until
   * Ashish confirms (§67 open; Maulik §103 #4). Not a cap.
   */
  opt_out_window_h: z.number().int().min(1).max(168).default(24),
  /**
   * ADM-25 error spike (Ashish 2026-12-01 row 13): a running push campaign
   * auto-pauses when failed sends are over `error_spike_fail_pct` % of its
   * sends in the last `error_spike_window_min` minutes, counted only once
   * `error_spike_min_sends` messages have gone out in that window. Resume
   * is manual.
   */
  error_spike_fail_pct: z.number().min(0.1).max(100).default(5),
  error_spike_window_min: z.number().int().min(1).max(1440).default(15),
  error_spike_min_sends: z.number().int().min(1).max(1_000_000).default(500),
});

export type NotifGuardrails = z.infer<typeof notifGuardrailsSchema>;

export const NOTIF_GUARDRAILS_DEFAULTS: NotifGuardrails = {
  daily_cap: 2,
  weekly_cap: 6,
  weekly_cap_fatigued: 4,
  weekly_cap_overlap: 8,
  quiet_hours: { start: '23:00', end: '09:00' },
  opt_out_window_h: 24,
  error_spike_fail_pct: 5,
  error_spike_window_min: 15,
  error_spike_min_sends: 500,
};

/** Reads the first stored shape (it also held Ramadan, dedupe and slot fields). */
export function upgradeStoredNotifGuardrails(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object') return stored;
  const s = stored as Record<string, unknown>;
  return {
    daily_cap: s.daily_cap,
    weekly_cap: s.weekly_cap,
    weekly_cap_fatigued: s.weekly_cap_fatigued,
    weekly_cap_overlap: s.weekly_cap_overlap,
    quiet_hours: s.quiet_hours,
    opt_out_window_h: s.opt_out_window_h,
    error_spike_fail_pct: s.error_spike_fail_pct,
    error_spike_window_min: s.error_spike_window_min,
    error_spike_min_sends: s.error_spike_min_sends,
  };
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
