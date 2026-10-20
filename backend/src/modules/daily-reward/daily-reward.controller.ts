import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { UserDailyRewardService } from './userDailyRewardService.service';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
import { ClaimRewardDto } from './dto/claim-reward.dto';

@Controller('reward')
export class DailyRewardController {
  constructor(private readonly rewardService: UserDailyRewardService) {}

  // <=========================== Daily Rewards endpoints ===========================>

  /** Active 7-day cycle with today's slot and bumper info for Unity. */
  @Get('daily-reward')
  @HttpCode(HttpStatus.OK)
  getDailyReward(@Req() req: FastifyRequest) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.rewardService.getDailyReward(req.user);
  }

  /** Claim bitmask and per-day reward assets for the signed-in user. */
  @Get('reward-progress')
  @HttpCode(HttpStatus.OK)
  getUserRewardProgress(@Req() req: FastifyRequest) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.rewardService.getUserRewardProgress(req.user);
  }

  /** Claims today's daily reward or bumper when eligible. Body: `{ isBumper? }`. */
  @Post('claim')
  @HttpCode(HttpStatus.OK)
  claimRewardPost(@Req() req: FastifyRequest, @Body() body: ClaimRewardDto) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.rewardService.claimReward(req.user, body.isBumper ?? false);
  }

  /**
   * Legacy GET form of the claim, kept for the shipped Unity client
   * (P0.2.7.2). New clients use `POST /reward/claim`.
   */
  @Get('claim')
  @HttpCode(HttpStatus.OK)
  claimReward(@Req() req: FastifyRequest, @Query() query: ClaimRewardDto) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.rewardService.claimReward(req.user, query.isBumper ?? false);
  }

  // TODO: remove it on production
  /** Test helper: seed daily-reward cycle documents. */
  @AdminOnly()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedReward() {
    return this.rewardService.seedReward();
  }

  // TODO: remove it on production
  /** Test helper: reset all users' reward-progress rows. */
  @AdminOnly()
  @Get('progress/reset')
  @HttpCode(HttpStatus.OK)
  resetReward() {
    return this.rewardService.resetReward();
  }
}
