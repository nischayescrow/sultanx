import { Controller } from '@nestjs/common';
import { RankConfigService } from './rank-config.service';
import { RankXpCalculatorService } from './rank-xp-calculator.service';

@Controller('rank-config')
export class RankConfigController {
  constructor(
    private readonly rankConfigService: RankConfigService,
    private readonly rankXpCalculator: RankXpCalculatorService,
  ) {}
}
