import { Controller } from '@nestjs/common';
import { ScoreConfigService } from './score-config.service';

@Controller('score-config')
export class ScoreConfigController {
  constructor(private readonly scoreConfigService: ScoreConfigService) {}
}
