import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Req,
  UnauthorizedException,
} from '@nestjs/common';

import { RewardService } from './reward.service';
import type { Request } from 'express';

@Controller('reward')
export class DailyRewardController {
  constructor(private readonly rewardService: RewardService) {}

  // <=========================== Daily Rewards endpoints ===========================>

  @Get('daily-reward')
  @HttpCode(HttpStatus.OK)
  getDailyReward() {
    return this.rewardService.getDailyReward();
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
  claimReward(@Req() req: Request) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.rewardService.claimReward(req.user.id);
  }

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seed() {
    return this.rewardService.seed();
  }
}
