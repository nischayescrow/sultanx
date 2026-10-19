import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { PlaySessionService } from './play-session.service';
import { OpenPlaySessionDto } from './dto/open-play-session.dto';
import type { PlaySessionView } from './types/play-session.types';

@Controller('play-sessions')
export class PlaySessionController {
  constructor(private readonly playSessions: PlaySessionService) {}

  /** Called on cold start and on return from background (Handoff #3). */
  @Post()
  @HttpCode(HttpStatus.OK)
  async open(
    @Req() req: FastifyRequest,
    @Body() body: OpenPlaySessionDto,
  ): Promise<{ data: PlaySessionView }> {
    if (!req.user) throw new UnauthorizedException();
    return { data: await this.playSessions.open(req.user, body.reason) };
  }
}
