import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';

import type { Request } from 'express';
import { DailyRewardService } from './daily-reward.service';
import { UserDailyRewardService } from './userDailyRewardService.service';

@Controller('reward')
export class DailyRewardController {
  constructor(private readonly rewardService: UserDailyRewardService) {}

  // <=========================== Daily Rewards endpoints ===========================>

  @Get('daily-reward')
  @HttpCode(HttpStatus.OK)
  getDailyReward(@Req() req: Request) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.rewardService.getDailyReward(req.user.id);
  }

  @Get('reward-progress')
  @HttpCode(HttpStatus.OK)
  getUserRewardProgress(@Req() req: Request) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.rewardService.getUserRewardProgress(req.user.id);
  }

  @Get('claim')
  @HttpCode(HttpStatus.OK)
  claimReward(
    @Req() req: Request,
    @Query('isBumper') isBumper: boolean = false,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.rewardService.claimReward(req.user.id, isBumper);
  }

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedReward() {
    return this.rewardService.seedReward();
  }

  @Get('progress/reset')
  @HttpCode(HttpStatus.OK)
  resetReward() {
    return this.rewardService.resetReward();
  }
}
