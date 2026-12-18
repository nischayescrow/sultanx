import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from './config.service';
import {
  LAUNCH_INDEX,
  ProsperityChange,
  ProsperityConfig,
  ProsperitySource,
  toBp,
} from './keys/prosperity.schema';
import type { LocalizedText } from './keys/localized-text';
import type { ConfigActor, ConfigVersion } from './types/config.types';

/** NEW-1: the first season a non-emergency change can start (Season 2, 1 Feb 2027). */
export const FIRST_CHANGE_SEASON = 2;

/** Max step per change: ±5 % of the index in force before it (LC Prosperity sheet). */
const MAX_STEP_PCT = 5;

export interface ProsperityRate {
  /** Index in force (1.00 at launch). */
  index: number;
  index_bp: number;
  /** Per-source fine-tune in basis points (10000 = ×1). */
  fine_tune_bp: number;
}

function reject(code: string, message: string): never {
  throw new BadRequestException({ code, message });
}

/** Index in force at `at`: the last change effective by then, else 1.00. */
export function indexAt(changes: ProsperityChange[], at: Date): number {
  let index = LAUNCH_INDEX;
  for (const change of changes) {
    if (Date.parse(change.effective_from) <= at.getTime()) index = change.index;
  }
  return index;
}

/**
 * BF61 A2-I1 (Ashish 2026-12-14): the value a ROLL BACK may return to, or
 * null. When the last change in force is an emergency change, the index in
 * force before it; a change back to exactly that value may pass the ±5 %
 * step. It is still an emergency change (exploit, disclosure, Treasury
 * Statement, NT-031 at go-live, LEAD approval).
 */
export function rollbackTarget(history: ProsperityChange[]): number | null {
  const last = history.at(-1);
  if (!last?.emergency) return null;
  return history.at(-2)?.index ?? LAUNCH_INDEX;
}

/**
 * BF61 A2-I4: the server, not the admin form, dates an emergency change.
 * The pending change (the first one not in force at `at` under `current`) is
 * stamped with `at` when it is an emergency change; everything else is kept.
 * Runs when a draft is saved and again when it goes live.
 */
export function stampEmergency(
  next: ProsperityConfig,
  current: ProsperityConfig,
  at: Date,
): ProsperityConfig {
  const inForce = current.changes.filter(
    (c) => Date.parse(c.effective_from) <= at.getTime(),
  ).length;
  const pending = next.changes[inForce];
  if (!pending?.emergency) return next;
  const stamp = at.toISOString();
  if (pending.effective_from === stamp) return next;
  const changes = [...next.changes];
  changes[inForce] = { ...pending, effective_from: stamp };
  return { ...next, changes };
}

/** Rate for an RC grant (the index applies to all five sources, NEW-1). */
export function rateOf(
  config: ProsperityConfig,
  source: ProsperitySource,
  at: Date,
): ProsperityRate {
  const index = indexAt(config.changes, at);
  return {
    index,
    index_bp: toBp(index),
    fine_tune_bp: toBp(config.source_fine_tune[source]),
  };
}

/** granted = floor(base × index × fine-tune), in integer basis points (gap G-12). */
export function applyRate(base: number, rate: ProsperityRate): number {
  return Math.floor((base * rate.index_bp * rate.fine_tune_bp) / 100_000_000);
}

/** As applyRate, with the index a ledger row stores (index × fine-tune). */
export function applyIndex(base: number, index: number): number {
  return Math.floor((base * Math.round(index * 100_000_000)) / 100_000_000);
}

/**
 * Prosperity Index / Royal Treasury Rate (Handoff #4, Tycoon_Economy R13–R20).
 * The only RC lever: it multiplies base RC at grant time, after floor(EXP ÷ 5).
 *
 * Every activation of the `prosperity` key must keep past changes as they
 * were, and may add (or replace) one pending change that:
 * - stays within 0.80–1.25 and ±5 % of the index in force before it, except
 *   an emergency ROLL BACK to the exact index in force before the last
 *   emergency change (BF61 A2-I1, Ashish 2026-12-14);
 * - carries a Treasury Statement (EN; AR from Phase 2);
 * - starts at the next season boundary, or now when `emergency` with a
 *   disclosure and the category `exploit` (Ashish 2026-12-01 row 11,
 *   Tycoon #15). NT-031 goes to the Inbox when the change goes live. The
 *   server stamps an emergency change's start when it is saved and when it
 *   goes live (BF61 A2-I4).
 */
@Injectable()
export class ProsperityService implements OnModuleInit {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
  ) {}

  onModuleInit(): void {
    this.config.registerStamp('prosperity', stampEmergency);
    this.config.registerGuard('prosperity', (next, current, at) =>
      this.checkTransition(next, current, at),
    );
  }

  async indexFor(
    source: ProsperitySource,
    at: Date = this.clock.now(),
  ): Promise<ProsperityRate> {
    return rateOf(await this.config.get('prosperity'), source, at);
  }

  /** Base RC → granted RC for `source` at `at`. */
  async apply(
    base: number,
    source: ProsperitySource,
    at: Date = this.clock.now(),
  ): Promise<{ base: number; granted: number; rate: ProsperityRate }> {
    const rate = await this.indexFor(source, at);
    return { base, granted: applyRate(base, rate), rate };
  }

  /**
   * The next change window: the start of the season after the one containing
   * `at` (`season_calendar`), and never before Season 2. BF34b NEW-1 (Ashish
   * 2026-11-30 #4, Maulik §99): Season 1 runs on the launch values, so the
   * first window is 1 Feb 2027 and a change proposed before 1 Jan waits for it.
   */
  async nextSeasonStart(at: Date): Promise<Date> {
    const { seasons } = await this.config.get('season_calendar');
    const current = this.clock.seasonIndex(seasons, at);
    return this.clock.seasonBounds(
      Math.max(current + 1, FIRST_CHANGE_SEASON),
      seasons,
    ).start;
  }

  /**
   * Drafts a new index: from the next season start, or immediately in an
   * emergency. Replaces a change that is still pending. Activate it through
   * `RemoteConfigService.activate('prosperity', version)`.
   */
  async proposeIndex(
    input: {
      index: number;
      statement: LocalizedText;
      emergency?: boolean;
      disclosure?: LocalizedText | null;
      category?: ProsperityChange['category'];
      market_review_ref?: string | null;
    },
    actor: ConfigActor = {},
  ): Promise<ConfigVersion<'prosperity'>> {
    const at = this.clock.now();
    const current = (await this.config.getActive('prosperity', { fresh: true }))
      .payload;
    const emergency = input.emergency ?? false;
    const start = emergency ? at : await this.nextSeasonStart(at);
    const history = current.changes.filter(
      (c) => Date.parse(c.effective_from) <= at.getTime(),
    );
    const next: ProsperityConfig = {
      ...current,
      changes: [
        ...history,
        {
          index: input.index,
          effective_from: start.toISOString(),
          emergency,
          statement: input.statement,
          disclosure: input.disclosure ?? null,
          ...(input.category ? { category: input.category } : {}),
          ...(input.market_review_ref
            ? { market_review_ref: input.market_review_ref }
            : {}),
        },
      ],
    };
    return this.config.createDraft('prosperity', next, actor);
  }

  private async checkTransition(
    next: ProsperityConfig,
    current: ProsperityConfig,
    at: Date,
  ): Promise<void> {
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
      reject(
        'PROSPERITY_ONE_PENDING',
        'Only one pending index change at a time',
      );
    }
    if (added.length === 0) return;

    const pending = current.changes[history.length];
    if (pending && isDeepStrictEqual(pending, added[0])) return;

    await this.checkChange(added[0], history, at);
  }

  private async checkChange(
    change: ProsperityChange,
    history: ProsperityChange[],
    at: Date,
  ): Promise<void> {
    const previous = history.at(-1);
    const prevBp = toBp(previous?.index ?? LAUNCH_INDEX);
    const nextBp = toBp(change.index);
    if (nextBp === prevBp) {
      reject('PROSPERITY_NO_CHANGE', 'The index is already at this value');
    }
    const target = change.emergency ? rollbackTarget(history) : null;
    const rollback = target !== null && toBp(target) === nextBp;
    if (!rollback && Math.abs(nextBp - prevBp) * 100 > MAX_STEP_PCT * prevBp) {
      reject(
        'PROSPERITY_STEP_TOO_LARGE',
        `A change may move the index by at most ±${MAX_STEP_PCT}%`,
      );
    }

    const from = Date.parse(change.effective_from);
    if (previous && from <= Date.parse(previous.effective_from)) {
      reject(
        'PROSPERITY_OUT_OF_ORDER',
        'A change must start after the last one',
      );
    }

    if (change.emergency) {
      if (change.category !== 'exploit') {
        reject(
          'PROSPERITY_EMERGENCY_EXPLOIT_ONLY',
          'An emergency change is for an exploit only; any other change waits for the next change window',
        );
      }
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

    if (change.category) {
      reject(
        'PROSPERITY_CATEGORY_EMERGENCY_ONLY',
        'Only an emergency change has a category',
      );
    }
    const start = await this.nextSeasonStart(at);
    if (from !== start.getTime()) {
      reject(
        'PROSPERITY_SEASON_BOUNDARY_ONLY',
        `A change takes effect at the next season start (${start.toISOString()})`,
      );
    }
  }
}
