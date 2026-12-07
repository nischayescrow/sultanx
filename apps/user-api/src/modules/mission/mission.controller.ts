import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { MissionService } from './mission.service';
import { MissionBoardService } from './mission-board.service';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';
import { ClaimMissionDto } from './dto/claim-mission.dto';

@Controller('missions')
export class MissionController {
  constructor(
    private readonly missionService: MissionService,
    private readonly missionBoardService: MissionBoardService,
  ) {}

  /** Unity Mission screen — current daily + weekly with progress. */
  @Get('board')
  @HttpCode(HttpStatus.OK)
  getBoard(@Req() req: FastifyRequest) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.missionBoardService.getBoard(req.user);
  }

  /** Fallback when auto-grant left a mission COMPLETED. */
  @Post('claim')
  @HttpCode(HttpStatus.OK)
  claimReward(@Req() req: FastifyRequest, @Body() body: ClaimMissionDto) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.missionBoardService.claimMission(req.user, body.missionId);
  }

  // TODO: remove it on production
  /** Test seed: create zeroed mission-progress for all users missing a doc. */
  @AdminOnly()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedProgress() {
    return this.missionBoardService.seedAllUsersProgress();
  }
}
