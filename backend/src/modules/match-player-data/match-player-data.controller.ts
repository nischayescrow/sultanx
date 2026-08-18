import {
  Controller,
  Get,
  Body,
  Patch,
  HttpStatus,
  HttpCode,
  Query,
  Req,
  UnauthorizedException,
  BadRequestException,
  ParseEnumPipe,
  Post,
} from '@nestjs/common';
import { UpdateMatchPlayerDataDto } from './dto/create-match-player-data.dto';
import { MatchPlayerDataService } from './match-player-data.service';
import type { FastifyRequest } from 'fastify';
import {
  FindByUserIdDto,
  FindByUserIdStatsDto,
} from './dto/matchData-other.dto';
import { GenerateScoreBoardDto } from './dto/generate-scoreboard.dto';

@Controller('match-player-data')
export class MatchPlayerDataController {
  constructor(
    private readonly matchPlayerDataService: MatchPlayerDataService,
  ) {}

  @Get('user')
  @HttpCode(HttpStatus.OK)
  findByUserId(
    @Req() req: FastifyRequest,
    @Query() findByUserIdDto: FindByUserIdDto,
  ) {
    if (!req.user) throw new UnauthorizedException();

    return this.matchPlayerDataService.findByUserId(
      req.user,
      findByUserIdDto.room_type,
      findByUserIdDto.game_mode,
      findByUserIdDto.playerId,
    );
  }

  @Patch('update')
  @HttpCode(HttpStatus.OK)
  savePlayerMatchData(
    @Body() updateMatchPlayerDataDto: UpdateMatchPlayerDataDto,
    @Req() req: FastifyRequest,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchPlayerDataService.savePlayerMatchData(
      req.user,
      updateMatchPlayerDataDto,
    );
  }

  @Post('generate-scoreboard')
  @HttpCode(HttpStatus.OK)
  generateScoreBoard(
    @Body() dto: GenerateScoreBoardDto,
    @Req() req: FastifyRequest,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchPlayerDataService.generateScoreBoard(req.user, dto);
  }

  @Get('seed')
  // @Get('seed')
  // @HttpCode(HttpStatus.OK)
  // seedData() {
  //   return this.matchPlayerDataService.seedPlayerData();
  // }
  @Get('user-stats')
  @HttpCode(HttpStatus.OK)
  getUserMatchStats(
    @Req() req: FastifyRequest,
    @Query() findByUserIdStatsDto: FindByUserIdStatsDto,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchPlayerDataService.getUserMatchStats(
      req.user,
      findByUserIdStatsDto.game_mode,
      findByUserIdStatsDto.season,
      findByUserIdStatsDto.playerId,
    );
  }
}
