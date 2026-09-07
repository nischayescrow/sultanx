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
  Post,
} from '@nestjs/common';
import { SavePlayerMatchDataDto } from './dto/save-player-match-data.dto';
import { MatchPlayerDataService } from './match-player-data.service';
import type { FastifyRequest } from 'fastify';
import {
  FindByUserIdDto,
  FindByUserIdStatsDto,
} from './dto/matchData-other.dto';
import { ValidatePlayersBoardDataDto } from './dto/save-player-baord-data.dto';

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
    @Body() savePlayerMatchDataDto: SavePlayerMatchDataDto,
    @Req() req: FastifyRequest,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchPlayerDataService.savePlayerMatchData(
      req.user,
      savePlayerMatchDataDto,
    );
  }

  @Post('score-board')
  @HttpCode(HttpStatus.OK)
  validatePlayersBoardData(@Body() dto: ValidatePlayersBoardDataDto) {
    return this.matchPlayerDataService.validatePlayersBoardData(dto);
  }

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
