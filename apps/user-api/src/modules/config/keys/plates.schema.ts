import * as z from 'zod';

const price = z.number().int().min(1).max(1_000_000);

/**
 * `plates` key (Number Plate Economy; M20): shop class prices, the direct-buy
 * RG rate, search, Plate Drop Day timing, Crown auction rules and the 2-digit
 * Crown batch rules. The class of a number comes from `plate_tiers` (M16).
 * Every value is a GDD starting value; Ashish tunes them (Open Items 2, 3, 5).
 */
export const platesSchema = z
  .strictObject({
    /** Plate Tiers sheet: RC price per shop class (never by demand, #8). */
    prices: z.strictObject({
      Standard: price,
      Classic: price,
      Pattern: price,
      Short: price,
      Heritage: price,
      Prestige: price,
    }),
    /** Code A doubles the class price, capped (#8, Plate Tiers · Code A). */
    code_a: z.strictObject({
      multiplier: z.number().int().min(1).max(10),
      cap: price,
    }),
    /** RC per 1 RG for the direct-buy RG price (#22; default 10 RC = 1 RG). Never an exchange. */
    rg_rate: z.number().int().min(1).max(1000),
    search: z.strictObject({
      /** Available suggestions when a number is taken or Crown-only (#7). */
      suggestions: z.number().int().min(0).max(10),
    }),
    /** Plate Drop Day defaults (#23, #28): Sunday 8 PM GST, open 72 h. */
    drop_day: z.strictObject({
      /** 0 = Sunday … 6 = Saturday, in GST (UTC+4). */
      weekday: z.number().int().min(0).max(6),
      hour_gst: z.number().int().min(0).max(23),
      window_hours: z.number().int().min(1).max(168),
    }),
    /** Crown auctions (#13–#17). */
    crown: z.strictObject({
      min_bid: price,
      step: price,
      min_hours: z.number().int().min(1).max(168),
      max_hours: z.number().int().min(1).max(168),
      /** Late bid window and the extension it adds (+2 min, #15). */
      anti_snipe_seconds: z.number().int().min(0).max(3600),
      /** VIP early-bidding window from the open (#17). */
      vip_window_hours: z.number().int().min(0).max(72),
    }),
    /** 2-digit Crown batches (#31); code A 2-digit plates use `crown`. */
    two_digit: z.strictObject({
      batch_size: z.number().int().min(1).max(500),
      reserve: price,
      step: price,
      hours: z.number().int().min(1).max(168),
      /** A Captain leads at most this many 2-digit auctions at once. */
      lead_cap: z.number().int().min(1).max(100),
    }),
  })
  .refine((c) => c.crown.min_hours <= c.crown.max_hours, {
    message: 'crown.min_hours must not be above crown.max_hours',
    path: ['crown'],
  });

export type PlatesConfig = z.infer<typeof platesSchema>;

/** GDD starting values (Number Plate Economy, Plate Tiers sheet, 2026-11-18). */
export const PLATES_DEFAULTS: PlatesConfig = {
  prices: {
    Standard: 50,
    Classic: 150,
    Pattern: 400,
    Short: 800,
    Heritage: 1200,
    Prestige: 2500,
  },
  code_a: { multiplier: 2, cap: 5000 },
  rg_rate: 10,
  search: { suggestions: 3 },
  drop_day: { weekday: 0, hour_gst: 20, window_hours: 72 },
  crown: {
    min_bid: 1000,
    step: 100,
    min_hours: 24,
    max_hours: 72,
    anti_snipe_seconds: 120,
    vip_window_hours: 2,
  },
  two_digit: {
    batch_size: 20,
    reserve: 500,
    step: 50,
    hours: 24,
    lead_cap: 3,
  },
};
