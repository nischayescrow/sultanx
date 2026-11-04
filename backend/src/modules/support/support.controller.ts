import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyRequest } from 'fastify';
import { Public } from '@/common/decorators/public.decorator';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { SupportService } from './support.service';
import { SupportContentService } from './support-content.service';
import { SUPPORT_TOKEN_HEADER } from './suspension.service';
import {
  ContentQueryDto,
  CreateTicketDto,
  TicketBodyDto,
  TicketListQueryDto,
} from './dto/support.dto';

/** Public routes are limited per IP. */
const PUBLIC_THROTTLE = {
  short: { limit: 5, ttl: 1000 },
  default: { limit: 60, ttl: 60_000 },
};

/**
 * M13 Support (canvas 7): SET-15 Legal, SET-16 Help Centre, SET-17 Appeal,
 * SET-18 Report a Problem. Suspended Captains have no session: their APP-12
 * routes take the support token from the refused sign-in in the
 * `x-support-token` header. See `docs/m13-support-client-changes.md`.
 */
@Controller('support')
export class SupportController {
  constructor(
    private readonly support: SupportService,
    private readonly content: SupportContentService,
  ) {}

  private uid(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  /** SET-16a/b Help Centre topics and articles. */
  @Public()
  @Throttle(PUBLIC_THROTTLE)
  @Get('help')
  help(@Query() q: ContentQueryDto) {
    return this.content.help(q.lang ?? Language.ENGLISH);
  }

  /** SET-15a/b legal documents, URLs and sections. */
  @Public()
  @Throttle(PUBLIC_THROTTLE)
  @Get('legal')
  legal(@Query() q: ContentQueryDto) {
    return this.content.legal(q.lang ?? Language.ENGLISH);
  }

  /** SET-16c Contact, SET-18 / 18b Report a Problem. */
  @Post('tickets')
  @HttpCode(HttpStatus.OK)
  create(@Req() req: FastifyRequest, @Body() body: CreateTicketDto) {
    return this.support.create(this.uid(req), body);
  }

  /** SET-16d My tickets. */
  @Get('tickets')
  list(@Req() req: FastifyRequest, @Query() q: TicketListQueryDto) {
    return this.support.listOwn(this.uid(req), q.limit ?? 20);
  }

  /** SET-16d thread; the NT-029 `support/ticket/{id}` deep link. */
  @Get('tickets/:ticketNo')
  get(@Req() req: FastifyRequest, @Param('ticketNo') ticketNo: string) {
    return this.support.getOwn(this.uid(req), ticketNo);
  }

  /** APP-12: the suspension, its appeal and the Captain's tickets. */
  @Public()
  @Throttle(PUBLIC_THROTTLE)
  @Get('suspension')
  suspension(@Headers(SUPPORT_TOKEN_HEADER) token: string | undefined) {
    return this.support.suspendedState(token);
  }

  /** SET-17 Appeal this decision (one per suspension). */
  @Public()
  @Throttle(PUBLIC_THROTTLE)
  @Post('suspension/appeal')
  @HttpCode(HttpStatus.OK)
  appeal(
    @Headers(SUPPORT_TOKEN_HEADER) token: string | undefined,
    @Body() body: TicketBodyDto,
  ) {
    return this.support.appeal(token, body);
  }

  /** SET-18c Report a Problem from the suspension screen. */
  @Public()
  @Throttle(PUBLIC_THROTTLE)
  @Post('suspension/tickets')
  @HttpCode(HttpStatus.OK)
  reportSuspended(
    @Headers(SUPPORT_TOKEN_HEADER) token: string | undefined,
    @Body() body: TicketBodyDto,
  ) {
    return this.support.reportSuspended(token, body);
  }
}
