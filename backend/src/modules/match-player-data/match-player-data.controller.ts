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
} from '@nestjs/common';
import { UpdateMatchPlayerDataDto } from './dto/create-match-player-data.dto';
import { MatchPlayerDataService } from './match-player-data.service';
import type { FastifyRequest } from 'fastify';
import { UserStateSeasons } from './schemas/match-players-data.schema';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';
import {
  FindByUserIdDto,
  FindByUserIdStatsDto,
} from './dto/matchData-other.dto';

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
    );
  }

  @Patch('update')
  @HttpCode(HttpStatus.OK)
  addPlayerMatchData(
    @Body() updateMatchPlayerDataDto: UpdateMatchPlayerDataDto,
    @Req() req: FastifyRequest,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchPlayerDataService.addPlayerMatchData(
      req.user,
      updateMatchPlayerDataDto,
    );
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
    );
  }
}
