import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Body,
} from '@nestjs/common';
import { AchievementProgressService } from './achievement-progress.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('players')
@Controller('achievement-progress')
export class AchievementProgressController {
  constructor(
    private readonly achievementProgressService: AchievementProgressService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.achievementProgressService.findById(id);
  }
}
