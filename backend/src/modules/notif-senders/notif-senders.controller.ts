import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyRequest } from 'fastify';
import { InappShownDto, ReaskDto } from './notif-senders.dto';
import { NotifInappService } from './notif-inapp.service';

const THROTTLE = { default: { limit: 30, ttl: 60_000 } };

/** BF25: NT-006 in-app pace card (LOB-07a) and the permission re-ask. */
@Controller('v1/notif')
export class NotifSendersController {
  constructor(private readonly inapp: NotifInappService) {}

  private userOf(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  /** Session start: the NT-006 card to show on the Lobby, or null. */
  @Get('inapp/pace')
  @Throttle(THROTTLE)
  async pace(@Req() req: FastifyRequest) {
    return { data: await this.inapp.pace(this.userOf(req)) };
  }

  /** The card was shown (once a week max). */
  @Post('inapp/shown')
  @Throttle(THROTTLE)
  @HttpCode(HttpStatus.OK)
  async shown(@Req() req: FastifyRequest, @Body() body: InappShownDto) {
    return {
      data: { logged: await this.inapp.shown(this.userOf(req), body.nt) },
    };
  }

  /** FTU-06 asked for the OS permission (the re-ask 30 d clock starts). */
  @Post('permission/asked')
  @Throttle(THROTTLE)
  @HttpCode(HttpStatus.OK)
  async asked(@Req() req: FastifyRequest) {
    return {
      data: { recorded: await this.inapp.firstAsked(this.userOf(req)) },
    };
  }

  /** A value moment: show the pre-prompt again? (a yes is recorded). */
  @Post('permission/reask')
  @Throttle(THROTTLE)
  @HttpCode(HttpStatus.OK)
  async reask(@Req() req: FastifyRequest, @Body() body: ReaskDto) {
    return {
      data: await this.inapp.reask(
        this.userOf(req),
        body.moment,
        body.permission,
      ),
    };
  }
}
