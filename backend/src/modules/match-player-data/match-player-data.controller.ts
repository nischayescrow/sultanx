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
import { UserStateSeasons } from './schemas/match-players-data.schema';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';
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

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findById(@Param('id', ParseMongoIdPipe) id: string) {
  //   return this.matchPlayerDataService.findById(id);
  // }

  // @Get('user')
  // @HttpCode(HttpStatus.OK)
  // findByUserId(
  //   @Req() req: FastifyRequest,
  //   @Query('room_type') room_type: RoomType,
  //   @Query('game_mode') game_mode: number,
  //   @Query('limit') limit: number,
  //   @Query('page') page: number,
  // ) {
  //   if (!req.user) throw new UnauthorizedException();

  //   if (room_type > 2 || room_type < 0 || game_mode < 0 || game_mode > 2) {
  //     throw new BadRequestException(
  //       'Room Type and Game mode must be from 0,1,2',
  //     );
  //   }

  //   return this.matchPlayerDataService.findByUserId(
  //     req.user,
  //     room_type,
  //     game_mode,
  //     limit,
  //     page,
  //   );
  // }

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

  // @Get('match/:id')
  // @HttpCode(HttpStatus.OK)
  // findByMatchId(@Param('id', ParseMongoIdPipe) id: string) {
  //   return this.matchPlayerDataService.findByMatchId(id);
  // }

  // @Post('create')
  // @HttpCode(HttpStatus.CREATED)
  // create(
  //   @Body() createMatchPlayerDataDto: CreateMatchPlayerDataDto,
  //   @Req() req: FastifyRequest,
  // ) {
  //   if (!req.user) {
  //     throw new UnauthorizedException();
  //   }

  //   return this.matchPlayerDataService.create(
  //     req.user,
  //     createMatchPlayerDataDto,
  //   );
  // }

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
    );
  }
}
