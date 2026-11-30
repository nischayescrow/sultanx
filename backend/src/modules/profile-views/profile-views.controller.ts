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
import { RecordViewDto } from './profile-views.dto';
import type { ViewKind } from './profile-views.rules';
import { ProfileViewsService } from './profile-views.service';

const THROTTLE = { default: { limit: 60, ttl: 60_000 } };

/** BF24 · SOC-05 "Who viewed you" (owner only) and the view log. */
@Controller('insights')
export class ProfileViewsController {
  constructor(private readonly views: ProfileViewsService) {}

  private userOf(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  /** The caller's own viewer list (never another Captain's). */
  @Get('viewers')
  @Throttle(THROTTLE)
  async viewers(@Req() req: FastifyRequest) {
    return { data: await this.views.viewers(this.userOf(req)) };
  }

  /** A full Profile Card / Garage tab of another Captain was opened. */
  @Post('views')
  @Throttle(THROTTLE)
  @HttpCode(HttpStatus.OK)
  async record(@Req() req: FastifyRequest, @Body() body: RecordViewDto) {
    await this.views.record(
      this.userOf(req),
      body.player_id,
      body.kind as ViewKind,
    );
    return { data: { ok: true } };
  }
}
