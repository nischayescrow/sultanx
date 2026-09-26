import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  HttpStatus,
  HttpCode,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { MatchHistoryService } from './match-history.service';
import { CreateMatchHistoryDto } from './dto/create-match-history.dto';
import { FrontEndUpdateMatchDto } from './dto/front-end-update-match-history.dto';
import type { FastifyRequest } from 'fastify';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('match-history')
export class MatchHistoryController {
  constructor(private readonly matchHistoryService: MatchHistoryService) {}

  /** Load a match record by Mongo id (includes Redis cache when no projection). */
  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.matchHistoryService.findById(id);
  }

  // roomId is a string business id, not a Mongo ObjectId
  /** Resolve the active (CREATED) match for a Unity room id string. */
  @Get('room/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('id') id: string) {
    return this.matchHistoryService.findByRoomId(id.trim());
  }

  /** Join or create match for room_id, ensure player join stub, mark user IN_GAME. */
  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body() createMatchHistoryDto: CreateMatchHistoryDto,
    @Req() req: FastifyRequest,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchHistoryService.create(req.user, createMatchHistoryDto);
  }

  /** Client-driven status/end time update; only players in the match may update. */
  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updateMatchHistoryDto: FrontEndUpdateMatchDto,
    @Req() req: FastifyRequest,
  ) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.matchHistoryService.updateById(
      req.user,
      id,
      updateMatchHistoryDto,
    );
  }
}
