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
