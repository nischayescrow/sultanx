import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';
import { ChallengeService } from './challenge.service';

@Controller('challenge')
export class ChallengeController {
  constructor(private readonly challengeService: ChallengeService) {}

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findById(
  //   @Param('id', ParseMongoIdPipe) id: string,
  //   @Req() req: FastifyRequest,
  // ) {
  //   return this.challengeService.findById(id, req.user);
  // }

  // @Get('by-code/:code')
  // @HttpCode(HttpStatus.OK)
  // findByCode(@Param('code') code: string, @Req() req: FastifyRequest) {
  //   return this.challengeService.findByCode(code, req.user);
  // }

  // @Get('findall')
  // @HttpCode(HttpStatus.OK)
  // findAll(
  //   @Query('limit') limit: number,
  //   @Query('page') page: number,
  //   @Req() req: FastifyRequest,
  // ) {
  //   return this.challengeService.findAll(limit, page, req.user);
  // }

  @Get('by-mode/:gameModeId')
  @HttpCode(HttpStatus.OK)
  findAllByMode(
    @Param('gameModeId', ParseMongoIdPipe) gameModeId: string,
    @Req() req: FastifyRequest,
  ) {
    return this.challengeService.findAllByMode(gameModeId, req.user);
  }
}
