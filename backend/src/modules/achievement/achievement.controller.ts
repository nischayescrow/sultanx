import { Controller, Get } from '@nestjs/common';
import { AchievementService } from './achievement.service';

@Controller('achievement')
export class AchievementController {
  constructor(private readonly achievementService: AchievementService) {}

  @Get()
  async findAll() {
    return {
      data: (await this.achievementService.findAll()).data,
      total: (await this.achievementService.findAll()).data.length,
    };
  }
}
