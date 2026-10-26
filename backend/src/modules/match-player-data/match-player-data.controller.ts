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
} from '@nestjs/common';
import { SavePlayerMatchDataDto } from './dto/save-player-match-data.dto';
import { MatchPlayerDataService } from './match-player-data.service';
import type { FastifyRequest } from 'fastify';
import {
  FindByUserIdDto,
  FindByUserIdStatsDto,
  FindMatchScoreboardDto,
} from './dto/matchData-other.dto';

@Controller('match-player-data')
export class MatchPlayerDataController {
  constructor(
    private readonly matchPlayerDataService: MatchPlayerDataService,
  ) {}

  /** Deprecated (M09): use GET /profile/history. Owner only: another player's id gets 403 HISTORY_OWNER_ONLY. */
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

  /** Lobby scoreboard snapshot for a match; optional playerId selects whose row gets localized WIN/LOSS/ELIMINATED status. */
  @Get('scoreboard')
  @HttpCode(HttpStatus.OK)
  getMatchScoreboard(
    @Req() req: FastifyRequest,
    @Query() findMatchScoreboardDto: FindMatchScoreboardDto,
  ) {
    if (!req.user) throw new UnauthorizedException();

    return this.matchPlayerDataService.getMatchScoreboard(
      req.user,
      findMatchScoreboardDto.match_id,
      findMatchScoreboardDto.playerId,
    );
  }

  /** End-of-match settle: scores, rewards, rank/leaderboard side-effects for the authenticated player. */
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

  /** Deprecated (M09): use GET /profile/:playerId/stats. Same numbers (ranked matches). */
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
