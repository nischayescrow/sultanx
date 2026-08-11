import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpStatus,
  HttpCode,
  Query,
  Req,
  UnauthorizedException,
  BadRequestException,
  ParseEnumPipe,
} from '@nestjs/common';
import {
  CreateMatchPlayerDataDto,
  UpdateMatchPlayerDataDto,
} from './dto/create-match-player-data.dto';
import { MatchPlayerDataService } from './match-player-data.service';
import type { FastifyRequest } from 'fastify';
import {
  MatchDataHistoryGameModeV2,
  RoomType,
  RoomTypeV2,
  UserStateSeasons,
} from './schemas/match-players-data.schema';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('match-player-data')
export class MatchPlayerDataController {
  constructor(
    private readonly matchPlayerDataService: MatchPlayerDataService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.matchPlayerDataService.findById(id);
  }

  @Get('user')
  @HttpCode(HttpStatus.OK)
  findByUserId(
    @Req() req: FastifyRequest,
    @Query('room_type') room_type: RoomType,
    @Query('game_mode') game_mode: number,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!req.user) throw new UnauthorizedException();

    if (room_type > 2 || room_type < 0 || game_mode < 0 || game_mode > 2) {
      throw new BadRequestException(
        'Room Type and Game mode must be from 0,1,2',
      );
    }

    return this.matchPlayerDataService.findByUserId(
      req.user,
      room_type,
      game_mode,
      limit,
      page,
    );
  }

  @Get('user/v2')
  @HttpCode(HttpStatus.OK)
  findByUserIdV2(
    @Req() req: FastifyRequest,
    @Query('room_type') room_type: RoomTypeV2,
    @Query('game_mode') game_mode: MatchDataHistoryGameModeV2,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!req.user) throw new UnauthorizedException();

    if (room_type > 2 || room_type < 0 || game_mode < 0 || game_mode > 2) {
      throw new BadRequestException(
        'Room Type and Game mode must be from 0,1,2',
      );
    }

    return this.matchPlayerDataService.findByUserIdV2(
      req.user,
      room_type,
      game_mode,
      limit,
      page,
    );
  }

  @Get('match/:id')
  @HttpCode(HttpStatus.OK)
  findByMatchId(@Param('id', ParseMongoIdPipe) id: string) {
    return this.matchPlayerDataService.findByMatchId(id);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() createMatchPlayerDataDto: CreateMatchPlayerDataDto,
    @Req() req: FastifyRequest,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchPlayerDataService.create(
      req.user,
      createMatchPlayerDataDto,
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

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedData() {
    return this.matchPlayerDataService.seedPlayerData();
  }

  @Get('user-stats')
  @HttpCode(HttpStatus.OK)
  getUserMatchStats(
    @Req() req: FastifyRequest,
    @Query('game_mode', ParseMongoIdPipe) game_mode: string,
    @Query('season', new ParseEnumPipe(UserStateSeasons))
    season: UserStateSeasons,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchPlayerDataService.getUserMatchStats(
      req.user,
      game_mode,
      season,
    );
  }
}
