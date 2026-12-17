import * as z from "zod";
import { fromRiyadhInput } from "../../game-config/datetime";
import type { BatchType, CrownBatchPayload, CrownKind, PlateAuctionRow } from "../services/plate-auction.service";

export const PLATE_COUNTRIES = ["UAE", "KSA", "KWT", "QAT", "BHR", "OMN"] as const;
export const BATCH_TYPES = ["headline", "two_digit"] as const;
export const BATCH_TYPE_LABEL: Record<BatchType, string> = { headline: "Headline / 1-digit", two_digit: "2-digit" };

/** #31: a 2-digit number (10–99) without code A runs on the 2-digit batch rules (DriftGame `auctionKindOf`). */
export const isTwoDigitBatch = (code: string, number: string) =>
  /^\d{2}$/.test(number) && number[0] !== "0" && code.toUpperCase() !== "A";

export type ParsedPlate = { line: number; text: string; code: string; number: string; error?: string };

/**
 * The board's plate list: one plate per line, "A 7", "A 1111", "KING". Digits
 * need their code letter; a VIP name is 2–12 letters with no code. DriftGame
 * accepts only Crown-list plates (NOT_CROWN otherwise).
 */
export const parsePlateLines = (text: string): ParsedPlate[] =>
  text
    .split(/\r?\n/)
    .map((raw, i) => ({ line: i + 1, text: raw.trim().replace(/\s+/g, " ").toUpperCase() }))
    .filter((l) => l.text.length > 0)
    .map((l) => {
      const coded = /^([A-Z]) ?(\d{1,5})$/.exec(l.text);
      if (coded) return { ...l, code: coded[1], number: coded[2] };
      if (/^[A-Z]{2,12}$/.test(l.text)) return { ...l, code: "", number: l.text };
      const error = /^\d{1,5}$/.test(l.text)
        ? "a number plate needs its code letter (A 7)"
        : "use a code letter and 1–5 digits (A 7) or a 2–12 letter name (KING)";
      return { ...l, code: "", number: "", error };
    });

/**
 * BF68 item 11: the "Opens" box is a Riyadh time (UTC+3, the game's clock), whatever
 * time zone the browser is in. The instant it stands for, or "" when empty / not a date.
 */
export const startsAtInstant = (value: string): string => (value ? fromRiyadhInput(value) : "");

/** A start this far in the past still counts as "now" (clock drift between the browser and the servers). */
export const START_GRACE_MS = 60_000;

export const BatchFormSchema = z
  .object({
    batchType: z.enum(BATCH_TYPES),
    country: z.enum(PLATE_COUNTRIES),
    /** `datetime-local` value on the Riyadh clock; empty = opens now. */
    startsAt: z
      .string()
      .refine((v) => !v || startsAtInstant(v) !== "", { message: "Invalid date" })
      // The game accepts a past start and creates an auction that is already over (endsAt in the past).
      .refine((v) => !v || new Date(startsAtInstant(v)).getTime() >= Date.now() - START_GRACE_MS, {
        message: "In the past: pick a later time, or leave it empty to open now",
      }),
    durationHours: z.number().int().min(1).max(168),
    platesText: z.string(),
  })
  .superRefine((f, ctx) => {
    const lines = parsePlateLines(f.platesText);
    const problems: string[] = [];
    if (lines.length === 0) problems.push("List at least one plate");
    if (lines.length > 50) problems.push("At most 50 plates in a batch");
    const seen = new Set<string>();
    for (const p of lines) {
      if (p.error) {
        problems.push(`Line ${p.line} (${p.text}): ${p.error}`);
        continue;
      }
      const key = `${p.code} ${p.number}`;
      if (seen.has(key)) problems.push(`Line ${p.line} (${p.text}): listed twice`);
      seen.add(key);
      const two = isTwoDigitBatch(p.code, p.number);
      if (f.batchType === "two_digit" && !two)
        problems.push(`Line ${p.line} (${p.text}): not a 2-digit batch plate (code A 2-digit uses headline rules)`);
      if (f.batchType === "headline" && two)
        problems.push(`Line ${p.line} (${p.text}): a 2-digit plate; schedule it as a 2-digit batch`);
    }
    if (problems.length) ctx.addIssue({ code: "custom", path: ["platesText"], message: problems.join(" · ") });
  });

export type BatchForm = z.infer<typeof BatchFormSchema>;

/** The board's Type column: "1-digit", "Repeated digits", "Headline", "Name", "2-digit batch". */
export const typeLabel = (row: Pick<PlateAuctionRow, "kind" | "crownKind" | "code">) => {
  if (row.kind === "two_digit") return "2-digit batch";
  const kind: CrownKind = row.crownKind;
  switch (kind) {
    case "single":
      return "1-digit";
    case "two_digit":
      return row.code ? `2-digit · code ${row.code}` : "2-digit";
    case "quad":
      return "Repeated digits";
    case "ramadan":
    case "headline":
      return "Headline";
    default:
      return "Name";
  }
};

/** The batch for the API: one country, the parsed plates, the batch type; a 2-digit batch runs its fixed length. */
export const toBatchPayload = (form: BatchForm): CrownBatchPayload => ({
  batchType: form.batchType,
  plates: parsePlateLines(form.platesText).map((p) => ({
    country: form.country,
    ...(p.code ? { code: p.code } : {}),
    number: p.number,
  })),
  ...(form.startsAt ? { startsAt: startsAtInstant(form.startsAt) } : {}),
  ...(form.batchType === "headline" ? { durationHours: form.durationHours } : {}),
});
