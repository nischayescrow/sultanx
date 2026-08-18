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

  @Get('by-mode/:gameModeId')
  @HttpCode(HttpStatus.OK)
  findAllByMode(
    @Param('gameModeId', ParseMongoIdPipe) gameModeId: string,
    @Req() req: FastifyRequest,
  ) {
    return this.challengeService.findAllByMode(gameModeId, req.user);
  }
}
