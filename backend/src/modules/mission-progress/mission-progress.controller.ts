import { Controller } from '@nestjs/common';
import { MissionProgressService } from './mission-progress.service';

@Controller('mission-progress')
export class MissionProgressController {
  constructor(
    private readonly missionProgressService: MissionProgressService,
  ) {}
}
