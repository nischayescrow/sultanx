import {
  BadRequestException,
  Controller,
  Get,
  Param,
  HttpCode,
  HttpStatus,
  Query,
} from '@nestjs/common';
import { AchievementService } from './achievement.service';
import { isObjectIdOrHexString } from 'mongoose';
import { RequirePermission } from '@/common/access/access.decorators';

const assertValidId = (id: string) => {
  if (!isObjectIdOrHexString(id.trim())) {
    throw new BadRequestException('Invalid achievement id!');
  }
};

/**
 * Legacy achievement catalog, read only. Tiers, thresholds and titles are the
 * DriftGame `ach_defs` key (MF5), edited on ADM-46 through the game config
 * API; the create/update/delete routes are retired.
 */
@RequirePermission('progression')
@Controller('admin/achievement')
export class AchievementController {
  constructor(private readonly achievementService: AchievementService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    assertValidId(id);
    return this.achievementService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchLevel(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.achievementService.findAll(limit, page);
    }

    return this.achievementService.search(text, limit, page);
  }
}
