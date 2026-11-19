import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { LiveEventsService } from './live-events.service';
import { BuyEventSetDto } from './dto/live-events.dto';

const EVENT_ID = /^[a-z0-9_-]{1,40}$/;

/**
 * M24 Live Events (LIV-01…05, PRG-12e). Every reward, price and countdown
 * base is the server's; the client sends no amounts.
 */
@Controller('live-events')
export class LiveEventsController {
  constructor(private readonly service: LiveEventsService) {}

  private user(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  private eventId(id: string): string {
    if (!EVENT_ID.test(id)) {
      throw new BadRequestException({ code: 'bad_event_id' });
    }
    return id;
  }

  /** LIV-01 Events tab: live + upcoming events, the LXP Boost banner. */
  @Get()
  @HttpCode(HttpStatus.OK)
  list(@Req() req: FastifyRequest) {
    return this.service.list(this.user(req));
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  detail(@Req() req: FastifyRequest, @Param('id') id: string) {
    return this.service.detail(this.user(req), this.eventId(id));
  }

  /** LIV-02: today's login-calendar day (a second claim the same day is a no-op). */
  @Post(':id/calendar/claim')
  @HttpCode(HttpStatus.OK)
  claim(@Req() req: FastifyRequest, @Param('id') id: string) {
    return this.service.claimCalendar(this.user(req), this.eventId(id));
  }

  /** LIV-05: the Event Set (RG, through the M17 purchase seam). */
  @Post(':id/set/buy')
  @HttpCode(HttpStatus.OK)
  buySet(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: BuyEventSetDto,
  ) {
    return this.service.buySet(
      this.user(req),
      this.eventId(id),
      body.idempotencyKey,
    );
  }

  /** Dev-only set grant (LIVE_EVENTS_DEV_GRANT=true outside production; 404 otherwise). */
  @Post(':id/set/dev-grant')
  @HttpCode(HttpStatus.OK)
  devGrant(@Req() req: FastifyRequest, @Param('id') id: string) {
    return this.service.devGrantSet(this.user(req), this.eventId(id));
  }
}
