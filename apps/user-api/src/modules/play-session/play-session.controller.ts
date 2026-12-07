import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  UnauthorizedException,
  forwardRef,
} from '@nestjs/common';
import { NotifService } from '@/modules/notif/notif.service';
import type { FastifyRequest } from 'fastify';
import { PlaySessionService } from './play-session.service';
import { OpenPlaySessionDto } from './dto/open-play-session.dto';
import type { PlaySessionView } from './types/play-session.types';

@Controller('play-sessions')
export class PlaySessionController {
  constructor(
    private readonly playSessions: PlaySessionService,
    @Inject(forwardRef(() => NotifService))
    private readonly notif: NotifService,
  ) {}

  /** Called on cold start and on return from background (Handoff #3). */
  @Post()
  @HttpCode(HttpStatus.OK)
  async open(
    @Req() req: FastifyRequest,
    @Body() body: OpenPlaySessionDto,
  ): Promise<{ data: PlaySessionView }> {
    if (!req.user) throw new UnauthorizedException();
    if (body.tz_name || body.tz_offset_min !== undefined) {
      await this.notif.captureZone(req.user, body);
    }
    return { data: await this.playSessions.open(req.user, body.reason) };
  }
}
