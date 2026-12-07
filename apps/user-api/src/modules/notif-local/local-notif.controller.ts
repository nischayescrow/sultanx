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
import { LocalReportDto } from './local-notif.dto';
import { LocalNotifService } from './local-notif.service';

const LOCAL_THROTTLE = { default: { limit: 30, ttl: 60_000 } };

/** NT-001 / NT-002 local notifications (BF17). */
@Controller('v1/notif/local')
export class LocalNotifController {
  constructor(private readonly local: LocalNotifService) {}

  private userOf(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  /** What to schedule at session end (replaces any earlier plan). */
  @Get('plan')
  @Throttle(LOCAL_THROTTLE)
  async plan(@Req() req: FastifyRequest) {
    return { data: await this.local.plan(this.userOf(req)) };
  }

  /** What the client scheduled, and what fired before this open. */
  @Post('report')
  @Throttle(LOCAL_THROTTLE)
  @HttpCode(HttpStatus.OK)
  async report(@Req() req: FastifyRequest, @Body() body: LocalReportDto) {
    return { data: await this.local.report(this.userOf(req), body) };
  }
}
