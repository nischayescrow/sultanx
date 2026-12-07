import * as z from 'zod';

/** A list of distinct strings (each entry once). */
function distinct<T extends z.ZodType<string>>(item: T) {
  return z
    .array(item)
    .max(500)
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((value, i) => {
        if (seen.has(value)) {
          ctx.addIssue({
            code: 'custom',
            path: [i],
            message: `${value} is listed twice`,
          });
        }
        seen.add(value);
      });
    });
}

const digits = (length: number) =>
  z.string().regex(new RegExp(`^\\d{${length}}$`), `expected ${length} digits`);

/**
 * `plate_tiers` key (Number Plate Economy Rules #10, #21, #29 + Plate Tiers
 * sheet; M16): the Crown and Heritage lists the server reads to work out each
 * plate's tag. The same lists hold in all 6 countries. Prestige and the lower
 * shop classes (Short, Pattern, Classic, Standard) are shape rules (repeats,
 * steps, pairs, mirrors, length) and are not configured here.
 */
export const plateTiersSchema = z.strictObject({
  crown: z.strictObject({
    /** 1- and 2-digit numbers in every code are Crown (leading zeros count: B 07). */
    max_digits: z.number().int().min(1).max(2),
    /** Code A repeated digits A 1111, A 2222 … A 9999 (9 plates) are Crown. */
    code_a_repeats: z.boolean(),
    /** Headline plates, code + number (A 786, A 0001 …); live ops adds more. */
    headline: distinct(
      z
        .string()
        .regex(/^[A-Z] \d{1,5}$/, "expected a code and number, e.g. 'A 786'"),
    ),
    /** Name plates (KING, SULTAN); live ops adds more. */
    names: distinct(
      z.string().regex(/^[A-Z]{2,12}$/, 'expected 2–12 capital letters'),
    ),
  }),
  heritage: z
    .strictObject({
      /** Hijri years, any code (4-digit numbers in this range). */
      hijri_years: z.strictObject({
        from: z.number().int().min(1000).max(9999),
        to: z.number().int().min(1000).max(9999),
      }),
      /** National days as day + month (DDMM). */
      national_days: distinct(digits(4)),
      /** Founding years. */
      founding_years: distinct(digits(4)),
      /** Dialling codes; their 4-digit forms with a leading 0 (0966 …) count too. */
      dialling_codes: distinct(digits(3)),
      /** 00X: 001…00N and 0001…000N in any code (code A 0001 is Crown by its headline). */
      zero_prefixed_max: z.number().int().min(0).max(9),
    })
    .refine((h) => h.hijri_years.from <= h.hijri_years.to, {
      message: 'hijri_years.from must not be after hijri_years.to',
      path: ['hijri_years'],
    }),
});

export type PlateTiersConfig = z.infer<typeof plateTiersSchema>;

/** The GDD lists (Plate Tiers sheet, published 2026-11-18). */
export const PLATE_TIERS_DEFAULTS: PlateTiersConfig = {
  crown: {
    max_digits: 2,
    code_a_repeats: true,
    headline: ['A 786', 'A 0001', 'A 0007', 'A 1000'],
    names: ['KING', 'SULTAN'],
  },
  heritage: {
    hijri_years: { from: 1400, to: 1499 },
    // 2309 KSA, 0212 UAE, 2502 Kuwait, 2011 Oman, 1812 Qatar, 1612 Bahrain
    national_days: ['2309', '0212', '2502', '2011', '1812', '1612'],
    founding_years: ['1932', '1961', '1970', '1971'],
    dialling_codes: ['966', '971', '965', '968', '974', '973'],
    zero_prefixed_max: 9,
  },
};
