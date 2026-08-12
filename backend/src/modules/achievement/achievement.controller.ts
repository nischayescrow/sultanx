import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { AchievementService } from './achievement.service';

@Controller('achievement')
export class AchievementController {
  constructor(private readonly achievementService: AchievementService) {}

  // @Get()
  // async findAll() {
  //   const result = await this.achievementService.findAll();
  //   return {
  //     data: result.data,
  //     total: result.data.length,
  //   };
  // }

  // @Get('seed-catalog')
  // @HttpCode(HttpStatus.OK)
  // seedCatalog() {
  //   return this.achievementService.seedCatalog();
  // }
}
