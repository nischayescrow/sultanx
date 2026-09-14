import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { MissionService } from './mission.service';
import { CreateMissionDto, UpdateMissionDto } from './dto/mission.dto';
import { MissionBoardService } from './mission-board.service';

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
  claimReward(@Req() req: FastifyRequest, @Body() body: { missionId: number }) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return this.missionBoardService.claimMission(req.user, body.missionId);
  }

  // @Get('list')
  // @HttpCode(HttpStatus.OK)
  // findActive() {
  //   return this.missionService.findActive();
  // }

  // @Get('list/season/:seasonId')
  // @HttpCode(HttpStatus.OK)
  // findBySeasonId(@Param('seasonId') seasonId: string) {
  //   return this.missionService.findBySeasonId(Number(seasonId));
  // }

  // @Get('findall')
  // @HttpCode(HttpStatus.OK)
  // findAll(@Query('limit') limit?: string, @Query('page') page?: string) {
  //   return this.missionService.findAll(
  //     limit ? Number(limit) : 10,
  //     page ? Number(page) : 0,
  //   );
  // }

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findById(@Param('id') id: string) {
  //   return this.missionService.findById(id.trim());
  // }
}
