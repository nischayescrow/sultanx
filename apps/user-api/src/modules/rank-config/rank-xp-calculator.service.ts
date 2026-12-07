import { Injectable } from '@nestjs/common';
import { calculateRankXp } from './rank-xp.calculator';
import { RankConfigConstants } from './types/rank-config.types';
import { RankXpCalcInput, RankXpCalcResult } from './types/rank-xp.types';

@Injectable()
export class RankXpCalculatorService {
  /** Computes RankXP from the active rules passed in by the caller. */
  calculate(
    input: RankXpCalcInput,
    config: RankConfigConstants,
  ): RankXpCalcResult {
    return calculateRankXp(input, config);
  }
}
