import type { ProsperityChange } from "./game-config.type";

/** Launch value (Tycoon Economy R20: ships at 1.00). */
export const LAUNCH_INDEX = 1;

/** Max step per change: ±5 % of the index in force (Tycoon Economy #14). */
export const MAX_STEP = 0.05;

/**
 * BF61 A2-I5: ADM-06a History when no change has taken effect yet (replaces
 * "The index has always been 1.00", which was wrong with a change scheduled).
 */
export const HISTORY_EMPTY = "No change has taken effect yet. The index is 1.00, the launch value.";

/** Index in force at `at`: the last change effective by then, else 1.00. */
export const indexAt = (changes: ProsperityChange[], at: number): number => {
  let index = LAUNCH_INDEX;
  for (const change of changes) {
    if (Date.parse(change.effective_from) <= at) index = change.index;
  }
  return index;
};

/**
 * BF61 A2-I1 (Ashish 2026-12-14): when the last change in force is an
 * emergency change, the index in force before it; an emergency change back to
 * exactly that value may pass the ±5 % step (the game checks the same rule).
 * Null otherwise.
 */
export const rollbackTarget = (history: ProsperityChange[]): number | null => {
  const last = history.at(-1);
  if (!last?.emergency) return null;
  return history.at(-2)?.index ?? LAUNCH_INDEX;
};

const bp = (value: number) => Math.round(value * 10_000);

/** True when `pending` is an emergency ROLL BACK to the value before the last emergency change. */
export const isRollback = (pending: ProsperityChange, history: ProsperityChange[]): boolean => {
  if (!pending.emergency) return false;
  const target = rollbackTarget(history);
  return target !== null && bp(target) === bp(pending.index);
};

/** "Step within ±5%": the step from the index in force, or an emergency roll back (BF61 A2-I1). */
export const stepOk = (
  pending: ProsperityChange,
  inForce: number,
  history: ProsperityChange[],
): boolean =>
  Math.abs(pending.index - inForce) / inForce <= MAX_STEP + 1e-9 || isRollback(pending, history);

export type HistoryRow = { change: ProsperityChange; scheduled: boolean };

/**
 * BF61 A2-I5: ADM-06a History rows, newest first: saved changes that have not
 * started yet are listed as scheduled, then the changes in effect.
 */
export const historyRows = (changes: ProsperityChange[], now: number): HistoryRow[] =>
  changes
    .map((change) => ({ change, scheduled: Date.parse(change.effective_from) > now }))
    .reverse();
