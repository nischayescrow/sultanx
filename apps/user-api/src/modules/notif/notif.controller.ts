import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyRequest } from 'fastify';
import { NotifService } from './notif.service';
import {
  DeliveryEventDto,
  RegisterTokenDto,
  UnregisterTokenDto,
  UpdatePreferencesDto,
} from './dto/notif.dto';

/** Rate limits from the Notifications API sheet. */
const TOKENS_THROTTLE = { default: { limit: 60, ttl: 60_000 } };
const PREFS_THROTTLE = { default: { limit: 30, ttl: 60_000 } };

/** Device tokens, SET-07 preferences and delivery events (M07). */
@Controller('v1/notif')
export class NotifController {
  constructor(private readonly notif: NotifService) {}

  private userOf(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  @Post('tokens')
  @Throttle(TOKENS_THROTTLE)
  @HttpCode(HttpStatus.OK)
  async register(@Req() req: FastifyRequest, @Body() body: RegisterTokenDto) {
    await this.notif.registerToken(this.userOf(req), body);
    return { data: { ok: true } };
  }

  @Delete('tokens')
  @Throttle(TOKENS_THROTTLE)
  @HttpCode(HttpStatus.OK)
  async unregister(
    @Req() req: FastifyRequest,
    @Body() body: UnregisterTokenDto,
  ) {
    const removed = await this.notif.unregisterToken(
      this.userOf(req),
      body.token,
    );
    return { data: { ok: true, removed } };
  }

  @Get('preferences')
  @Throttle(PREFS_THROTTLE)
  async preferences(@Req() req: FastifyRequest) {
    return { data: await this.notif.preferences(this.userOf(req)) };
  }

  @Put('preferences')
  @Throttle(PREFS_THROTTLE)
  async update(@Req() req: FastifyRequest, @Body() body: UpdatePreferencesDto) {
    return {
      data: await this.notif.updatePreferences(this.userOf(req), body),
    };
  }

  @Post('events')
  @Throttle(TOKENS_THROTTLE)
  @HttpCode(HttpStatus.OK)
  async event(@Req() req: FastifyRequest, @Body() body: DeliveryEventDto) {
    const recorded = await this.notif.recordEvent(this.userOf(req), body);
    return { data: { recorded } };
  }
}
