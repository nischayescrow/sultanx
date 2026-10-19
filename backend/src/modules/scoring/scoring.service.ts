import { Injectable } from '@nestjs/common';
import { SCORING_CONSTANTS_V1 } from './constants.v1';
import {
  assembleTimeline,
  assertScoringConstants,
  scoreTimeline,
} from './drift-scorer';
import {
  Samples,
  ScoreResult,
  ScoringConstants,
  ScoringWindow,
} from './scoring.types';

/** Scoring constants by version; a match pins the version from its ticket. */
const CONSTANTS_BY_VERSION: Readonly<Record<number, ScoringConstants>> = {
  1: SCORING_CONSTANTS_V1,
};

/**
 * Canonical server-side drift scoring (Handoff D1). Pure: no I/O. Every mode
 * (Duel, Elimination, Drift Club challenges, Training) scores through here.
 */
@Injectable()
export class ScoringService {
  constructor() {
    Object.values(CONSTANTS_BY_VERSION).forEach(assertScoringConstants);
  }

  latestVersion(): number {
    return Math.max(...Object.keys(CONSTANTS_BY_VERSION).map(Number));
  }

  constantsFor(version: number = this.latestVersion()): ScoringConstants {
    const constants = CONSTANTS_BY_VERSION[version];
    if (!constants) {
      throw new Error(`Unknown scoring constants version ${version}`);
    }
    return constants;
  }

  /** Scores one participant's telemetry batches (deduplicated by seq). */
  scoreBatches(
    batches: { tick_start: number; tick_count: number; samples: Samples }[],
    options: { version?: number; windows?: ScoringWindow[] } = {},
  ): ScoreResult {
    return scoreTimeline(
      assembleTimeline(batches),
      this.constantsFor(options.version),
      options.windows,
    );
  }
}
