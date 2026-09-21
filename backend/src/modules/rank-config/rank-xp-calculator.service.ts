import { Injectable } from '@nestjs/common';
import { RankConfigService } from './rank-config.service';
import { calculateRankXp } from './rank-xp.calculator';
import { RankConfigConstants } from './types/rank-config.types';
import { RankXpCalcInput, RankXpCalcResult } from './types/rank-xp.types';

@Injectable()
export class RankXpCalculatorService {
  constructor(private readonly rankConfigService: RankConfigService) {}

  /** Computes RankXP or derived values from config. */
  calculate(
    input: RankXpCalcInput,
    config: RankConfigConstants,
  ): RankXpCalcResult {
    return calculateRankXp(input, config);
  }

  /** Dry-run using active RankXP rules from Redis/Mongo (or a shared config). */
  async preview(
    input: RankXpCalcInput,
    config?: RankConfigConstants,
  ): Promise<RankXpCalcResult> {
    const cfg = config ?? (await this.rankConfigService.getActive());
    return this.calculate(input, cfg);
  }
}
