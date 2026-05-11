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
} from '@nestjs/common';
import { CreateMatchPlayerDataDto } from './dto/create-match-player-data.dto';
import { UpdateMatchPlayerDataDto } from './dto/update-match-player-data.dto';
import { MatchPlayerDataService } from './match-player-data.service';
import type { Request } from 'express';

@Controller('match-player-data')
export class MatchPlayerDataController {
  constructor(
    private readonly matchPlayerDataService: MatchPlayerDataService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.matchPlayerDataService.findById(id.trim());
  }

  @Get('user')
  @HttpCode(HttpStatus.OK)
  findByUserId(
    @Req() req: Request,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!req.user) throw new UnauthorizedException();

    return this.matchPlayerDataService.findByUserId(req.user.id, limit, page);
  }

  @Get('match/:id')
  @HttpCode(HttpStatus.OK)
  findByMatchId(@Param('id') id: string, @Query('user_id') user_id?: string) {
    return this.matchPlayerDataService.findByMatchId(id.trim(), user_id);
  }

  @Get('scoardboard/:match_id')
  @HttpCode(HttpStatus.OK)
  getMatchScoreBoard(@Param('match_id') match_id: string) {
    return this.matchPlayerDataService.getMatchScoreBoard(match_id.trim());
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() createMatchPlayerDataDto: CreateMatchPlayerDataDto,
    @Req() req: Request,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchPlayerDataService.create(
      req.user.id,
      createMatchPlayerDataDto,
    );
  }

  @Patch('update')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Body() updateMatchPlayerDataDto: UpdateMatchPlayerDataDto,
    @Req() req: Request,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchPlayerDataService.updateByUserIdAndMatchId(
      req.user.id,
      updateMatchPlayerDataDto,
    );
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.matchPlayerDataService.deleteById(id.trim());
  }

  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedData() {
    return this.matchPlayerDataService.seedPlayerData();
  }
}
