import * as z from "zod";
import type { CrownKind } from "../services/plate-auction.service";

export const PLATE_COUNTRIES = ["UAE", "KSA", "KWT", "QAT", "BHR", "OMN"] as const;

/** One Crown plate line: digits need a code letter (A–Z); a VIP name has no code. */
export const PlateLineSchema = z
  .object({
    country: z.enum(PLATE_COUNTRIES),
    code: z.string().trim().regex(/^[A-Za-z]?$/, "One letter A–Z"),
    number: z
      .string()
      .trim()
      .regex(/^(\d{1,5}|[A-Za-z]{2,12})$/, "1–5 digits, or a 2–12 letter name"),
  })
  .refine((p) => !/^\d+$/.test(p.number) || p.code.length === 1, {
    message: "A number plate needs its code letter",
    path: ["code"],
  })
  .refine((p) => /^\d+$/.test(p.number) || p.code.length === 0, {
    message: "A VIP name has no code letter",
    path: ["code"],
  });

/** A start this far in the past still counts as "now" (clock drift between the browser and the servers). */
export const START_GRACE_MS = 60_000;

export const CrownBatchFormSchema = z.object({
  plates: z.array(PlateLineSchema).min(1).max(50),
  /** `datetime-local` value; empty = opens now. */
  startsAt: z
    .string()
    .refine((v) => !v || !Number.isNaN(new Date(v).getTime()), { message: "Invalid date" })
    // The game accepts a past start and creates an auction that is already over (endsAt in the past).
    .refine((v) => !v || new Date(v).getTime() >= Date.now() - START_GRACE_MS, {
      message: "In the past: pick a later time, or leave it empty to open now",
    }),
  durationHours: z.number().int().min(1).max(168),
});

export type PlateLine = z.infer<typeof PlateLineSchema>;
export type CrownBatchForm = z.infer<typeof CrownBatchFormSchema>;

export const emptyPlateLine = (): PlateLine => ({ country: "UAE", code: "", number: "" });

/** #31: a 2-digit number (10–99) without code A runs on the 2-digit batch rules (DriftGame `auctionKindOf`). */
export const isTwoDigitBatch = (code: string, number: string) =>
  /^\d{2}$/.test(number) && number[0] !== "0" && code.toUpperCase() !== "A";

/** The category line, as the app shows it (STO-24 `PlatesModel.Kind`). */
export const crownKindLabel = (kind: CrownKind, code: string) => {
  switch (kind) {
    case "single":
      return "Single digit";
    case "two_digit":
      return code ? `Two digits · code ${code}` : "Two digits";
    case "quad":
      return "Quad";
    case "ramadan":
      return "Ramadan headline";
    case "headline":
      return "Headline number";
    default:
      return "VIP name";
  }
};

/** The plate as typed, upper case, for the API. */
export const toBatchPayload = (form: CrownBatchForm) => ({
  plates: form.plates.map((p) => ({
    country: p.country,
    ...(p.code ? { code: p.code.toUpperCase() } : {}),
    number: p.number.toUpperCase(),
  })),
  ...(form.startsAt ? { startsAt: new Date(form.startsAt).toISOString() } : {}),
  durationHours: form.durationHours,
});
