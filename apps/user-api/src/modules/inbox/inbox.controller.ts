import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyRequest } from 'fastify';
import { getContextLang } from '@/common/request-context/request-context';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { InboxService } from './inbox.service';
import { InboxListQueryDto, InboxMarkReadDto } from './dto/inbox.dto';

/** Notifications API sheet: 60/min per user. */
const INBOX_THROTTLE = { default: { limit: 60, ttl: 60_000 } };

/** LOB-08 Inbox (P7.18). Mark-read is a POST (no state-changing GETs, P0.2.7.2). */
@Controller('v1/notif/inbox')
@Throttle(INBOX_THROTTLE)
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  private userOf(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  /** Newest first, in the session language; `next_cursor` pages back. */
  @Get()
  @HttpCode(HttpStatus.OK)
  list(@Req() req: FastifyRequest, @Query() query: InboxListQueryDto) {
    const userId = this.userOf(req);
    const lang = getContextLang(userId) ?? Language.ENGLISH;
    return this.inbox.list(userId, lang, query);
  }

  /** Unread count for the LOB-01 mail badge (also pushed on `inbox:unread`). */
  @Get('unread')
  @HttpCode(HttpStatus.OK)
  async unread(@Req() req: FastifyRequest) {
    return { data: { unread: await this.inbox.unreadCount(this.userOf(req)) } };
  }

  @Post('read')
  @HttpCode(HttpStatus.OK)
  async markRead(@Req() req: FastifyRequest, @Body() body: InboxMarkReadDto) {
    return { data: await this.inbox.markRead(this.userOf(req), body) };
  }
}
