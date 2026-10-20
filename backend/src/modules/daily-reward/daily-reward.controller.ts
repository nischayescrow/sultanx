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
import { CalendarQueryDto } from './dto/calendar-query.dto';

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

  /**
   * LOB-03 weekly calendar (P5.7.7): Mon–Sun rewards with CLAIMED / MISSED /
   * AVAILABLE / TOMORROW / LOCKED, the active LXP boost and `?week=` (1–8 selector).
   */
  @Get('calendar')
  @HttpCode(HttpStatus.OK)
  getCalendar(@Req() req: FastifyRequest, @Query() query: CalendarQueryDto) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.rewardService.getCalendar(req.user, query.week);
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

  /**
   * Claims today's calendar reward (T27: RC through the ledger, idempotent;
   * a repeat the same day returns the same claim). `isBumper: true` is the
   * legacy bumper, only while `daily_reward.legacy_bumper` is on.
   */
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
