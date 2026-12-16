/**
 * BF68 item 4: what a number box does with what was typed. Pure, so the rule
 * can be run on its own with node (the frontend has no test runner).
 *
 *  - empty + `nullable`  -> null ("not set", a valid value)
 *  - empty, not nullable -> "empty": the box stays empty, the value is NOT
 *    changed to 0, and the form's Save stays off until a number is typed
 *  - a number            -> that number
 *  - anything else ("e", "-" while typing) -> ignored
 */
export type NumberBoxResult =
  | { kind: "empty" }
  | { kind: "null" }
  | { kind: "number"; value: number }
  | { kind: "ignore" };

export const readNumberBox = (raw: string, nullable: boolean): NumberBoxResult => {
  if (raw.trim() === "") return nullable ? { kind: "null" } : { kind: "empty" };
  const parsed = Number(raw);
  return Number.isNaN(parsed) ? { kind: "ignore" } : { kind: "number", value: parsed };
};

/** The message a zod number field gives while its box is empty (BF68 item 4, react-hook-form forms). */
export const NUMBER_REQUIRED = "Required: enter a number";

/**
 * react-hook-form fields: hand the typed text to `set`, the form's onChange.
 * An emptied box sets `null`, never 0, so the zod schema refuses Save with
 * NUMBER_REQUIRED (or saves null where the field allows it). Not `undefined`:
 * react-hook-form shows a field's default value for `undefined`, so the old
 * number came back in the box. A typed 0 stays 0; text that is not a number
 * yet ("-", "e") is ignored.
 */
export const applyNumberBox = (
  raw: string,
  nullable: boolean,
  set: (value: number | null) => void,
): void => {
  const r = readNumberBox(raw, nullable);
  if (r.kind === "ignore") return;
  set(r.kind === "number" ? r.value : null);
};

/** What a react-hook-form number box shows: "" for empty / null / NaN, so it stays controlled. */
export const numberBoxShown = (value: unknown): number | "" =>
  typeof value === "number" && !Number.isNaN(value) ? value : "";
