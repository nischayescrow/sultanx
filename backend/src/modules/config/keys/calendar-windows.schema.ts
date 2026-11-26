import * as z from 'zod';

const isoInstant = z.iso.datetime();

/**
 * `calendar_windows` key: the one shared live-ops calendar config (GDD
 * Notifications Guardrails "Ramadan window", A/B Testing "Freeze windows":
 * "Ramadan and freeze dates come from the one shared live-ops calendar
 * config"). Read by Notifications, A/B Testing and Live Ops.
 * - `ramadan`: the Ramadan dates + the SG-14 fasting-observance geos;
 *   null = not set.
 * - `freeze_windows`: A/B and Live Ops freezes (e.g. GCC launch month).
 *   `applies_to` says which A/B rule the game enforces in the window
 *   (A/B Freeze windows, M26 Maulik §65 M4): `med_high` = no Medium/High
 *   starts, `economy_pricing` = no economy or pricing tests; null = listed
 *   only. The `ramadan` dates also count as an `economy_pricing` window.
 * ADMIN only, reason required.
 */
export const calendarWindowsSchema = z
  .strictObject({
    ramadan: z
      .strictObject({
        from: isoInstant,
        to: isoInstant,
        /**
         * SG-14 geos (ISO 3166-1 alpha-2). Empty = every Captain: the server
         * stores no country yet.
         */
        geos: z
          .array(z.string().regex(/^[A-Z]{2}$/))
          .max(250)
          .refine((g) => new Set(g).size === g.length, 'geos repeat'),
      })
      .refine(
        (s) => Date.parse(s.from) < Date.parse(s.to),
        'from must be before to',
      )
      .nullable(),
    freeze_windows: z
      .array(
        z.strictObject({
          id: z.string().regex(/^[a-z0-9_-]{1,32}$/),
          label: z.string().trim().min(1).max(80),
          from: isoInstant,
          to: isoInstant,
          applies_to: z
            .enum(['med_high', 'economy_pricing'])
            .nullable()
            .default(null),
        }),
      )
      .max(50),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.freeze_windows.forEach((w, i) => {
      if (Date.parse(w.from) >= Date.parse(w.to)) {
        ctx.addIssue({
          code: 'custom',
          path: ['freeze_windows', i, 'to'],
          message: 'from must be before to',
        });
      }
      if (seen.has(w.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['freeze_windows', i, 'id'],
          message: `duplicate id ${w.id}`,
        });
      }
      seen.add(w.id);
    });
  });

export type CalendarWindows = z.infer<typeof calendarWindowsSchema>;

/**
 * Registry seed: an empty calendar. Dates never go live through a seed or a
 * migration; they arrive as a draft (`bf19cCalendarWindowsDraft`) and an
 * ADMIN activates them with a reason (BF19, Maulik §75.8).
 */
export const CALENDAR_WINDOWS_DEFAULTS: CalendarWindows = {
  ramadan: null,
  freeze_windows: [],
};

/** Ramadan 2027-02-08…03-10 (Riyadh days, end day included). */
const RAMADAN_2027 = {
  from: '2027-02-07T21:00:00.000Z',
  to: '2027-03-10T21:00:00.000Z',
};

/**
 * The launch calendar draft (BF19), from the A/B Testing Calendar sheet
 * (FREEZE rows) and Governance #7, Riyadh days, end day included: GCC launch
 * month 2027-02-01…02-28 and Ramadan 2027-02-08…03-10 (GDD 2026-11-26).
 * `ramadan` holds only the dates (Maulik §75.5): who gets the window stays
 * with Notifications (SG-14); `geos: []` because the server stores no
 * country yet.
 */
export const CALENDAR_WINDOWS_LAUNCH_2027: CalendarWindows = {
  ramadan: { ...RAMADAN_2027, geos: [] },
  freeze_windows: [
    {
      id: 'gcc_launch_2027',
      label: 'GCC launch month: no Medium/High starts',
      from: '2027-01-31T21:00:00.000Z',
      to: '2027-02-28T21:00:00.000Z',
      applies_to: 'med_high',
    },
    {
      id: 'ramadan_2027',
      label: 'Ramadan: no economy or pricing tests',
      ...RAMADAN_2027,
      applies_to: 'economy_pricing',
    },
  ],
};

/**
 * Ramadan mode for a Captain at `at`: inside the dates and in an SG-14 geo.
 * With no stored country, only an empty geo list (= every Captain) matches.
 */
export function inRamadan(
  cfg: CalendarWindows,
  at: Date,
  country: string | null = null,
): boolean {
  if (!cfg.ramadan) return false;
  const t = at.getTime();
  if (t < Date.parse(cfg.ramadan.from) || t >= Date.parse(cfg.ramadan.to)) {
    return false;
  }
  return (
    cfg.ramadan.geos.length === 0 ||
    (country !== null && cfg.ramadan.geos.includes(country))
  );
}
