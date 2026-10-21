import { BadRequestException } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import {
  riyadhSeasonBounds,
  riyadhSeasonIndex,
} from '../driftgame/clock/clock.util';
import {
  LAUNCH_INDEX,
  ProsperityChange,
  ProsperityConfig,
  toBp,
} from '../driftgame/config/keys/prosperity.schema';

/** Max step per change: ±5 % of the index in force before it (LC Prosperity sheet). */
const MAX_STEP_PCT = 5;

function reject(code: string, message: string): never {
  throw new BadRequestException({ code, message });
}

/** Start of the season after the one containing `at`; null with no calendar yet. */
export function nextSeasonStart(
  firstMonthKey: string | null,
  at: Date,
): Date | null {
  if (!firstMonthKey) return null;
  const current = riyadhSeasonIndex(at, firstMonthKey);
  return riyadhSeasonBounds(current + 1, firstMonthKey).start;
}

/**
 * Same rules as DriftGame ProsperityService.checkTransition: past changes are
 * kept as they were, and at most one pending change is added that
 * - stays within ±5 % of the index in force before it,
 * - starts after the last change,
 * - starts at the next season boundary, or now when `emergency` with a disclosure.
 * Range (0.80–1.25) and the AR/EN statement are enforced by the zod schema.
 */
export function checkProsperityTransition(
  next: ProsperityConfig,
  current: ProsperityConfig,
  at: Date,
  firstMonthKey: string | null,
): void {
  const history = current.changes.filter(
    (c) => Date.parse(c.effective_from) <= at.getTime(),
  );
  const keepsHistory =
    next.changes.length >= history.length &&
    history.every((c, i) => isDeepStrictEqual(c, next.changes[i]));
  if (!keepsHistory) {
    reject(
      'PROSPERITY_HISTORY_IMMUTABLE',
      'Changes already in effect cannot be edited or removed',
    );
  }

  const added = next.changes.slice(history.length);
  if (added.length > 1) {
    reject('PROSPERITY_ONE_PENDING', 'Only one pending index change at a time');
  }
  if (added.length === 0) return;

  const pending = current.changes[history.length];
  if (pending && isDeepStrictEqual(pending, added[0])) return;

  checkChange(added[0], history, at, firstMonthKey);
}

function checkChange(
  change: ProsperityChange,
  history: ProsperityChange[],
  at: Date,
  firstMonthKey: string | null,
): void {
  const previous = history.at(-1);
  const prevBp = toBp(previous?.index ?? LAUNCH_INDEX);
  const nextBp = toBp(change.index);
  if (nextBp === prevBp) {
    reject('PROSPERITY_NO_CHANGE', 'The index is already at this value');
  }
  if (Math.abs(nextBp - prevBp) * 100 > MAX_STEP_PCT * prevBp) {
    reject(
      'PROSPERITY_STEP_TOO_LARGE',
      `A change may move the index by at most ±${MAX_STEP_PCT}%`,
    );
  }

  const from = Date.parse(change.effective_from);
  if (previous && from <= Date.parse(previous.effective_from)) {
    reject('PROSPERITY_OUT_OF_ORDER', 'A change must start after the last one');
  }

  if (change.emergency) {
    if (!change.disclosure) {
      reject(
        'PROSPERITY_DISCLOSURE_REQUIRED',
        'An emergency change needs a disclosure',
      );
    }
    if (from > at.getTime()) {
      reject(
        'PROSPERITY_EMERGENCY_NOT_NOW',
        'An emergency change takes effect immediately',
      );
    }
    return;
  }

  const start = nextSeasonStart(firstMonthKey, at);
  if (!start) {
    reject(
      'SEASON_CALENDAR_UNSET',
      'No season calendar yet (Q-6): only emergency changes are possible',
    );
  }
  if (from !== start.getTime()) {
    reject(
      'PROSPERITY_SEASON_BOUNDARY_ONLY',
      `A change takes effect at the next season start (${start.toISOString()})`,
    );
  }
}
