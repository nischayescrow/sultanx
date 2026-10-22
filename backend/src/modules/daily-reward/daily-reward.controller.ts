import {
  Controller,
  Get,
  Body,
  Param,
  HttpCode,
  HttpStatus,
  Query,
} from '@nestjs/common';
import { DailyRewardService } from './daily-reward.service';
import { RequirePermission } from '@/common/access/access.decorators';

// Read-only (MF1): the Daily Reward calendar is DriftGame's `daily_reward` key.
@RequirePermission('progression')
@Controller('admin/reward')
export class DailyRewardController {
  constructor(private readonly dailyRewardService: DailyRewardService) {}

  // <=========================== Daily Rewards endpoints ===========================>

  @Get('daily-reward/find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.dailyRewardService.findById(id.trim());
  }

  @Get('daily-reward/findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit: number, @Query('page') page: number) {
    return this.dailyRewardService.findAll(limit, page);
  }

  @Get('daily-reward/search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length <= 0) {
      return this.dailyRewardService.findAll(limit, page);
    } else {
      return this.dailyRewardService.search(text, limit, page);
    }
  }
}
