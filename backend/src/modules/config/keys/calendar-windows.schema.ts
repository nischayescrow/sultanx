import * as z from 'zod';

const isoInstant = z.iso.datetime();

/**
 * `calendar_windows` key: the one shared live-ops calendar config (GDD
 * Notifications Guardrails "Ramadan window", A/B Testing "Freeze windows":
 * "Ramadan and freeze dates come from the one shared live-ops calendar
 * config"). Read by Notifications, A/B Testing and Live Ops.
 * - `ramadan`: the Ramadan dates + the SG-14 fasting-observance geos;
 *   null = not set.
 * - `freeze_windows`: A/B and Live Ops freezes (e.g. GCC launch month);
 *   stored here, enforced by the A/B calendar (M25).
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

export const CALENDAR_WINDOWS_DEFAULTS: CalendarWindows = {
  ramadan: null,
  freeze_windows: [],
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
