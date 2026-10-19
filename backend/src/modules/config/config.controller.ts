import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Public } from '@/common/decorators/public.decorator';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { ClientConfigQueryDto } from './dto/client-config-query.dto';
import {
  ClientConfigViewService,
  etagMatches,
} from './client-config-view.service';
import type { ClientConfigView } from './types/client-config-view.types';

/** Public, so limited per IP. Clients fetch at boot, on resume and every 5 minutes. */
const CLIENT_CONFIG_THROTTLE = {
  short: { limit: 10, ttl: 1000 },
  default: { limit: 120, ttl: 60_000 },
};

@Controller('config')
export class RemoteConfigController {
  constructor(private readonly view: ClientConfigViewService) {}

  /** Remote config for the game client (Handoff D5). Supports If-None-Match → 304. */
  @Public()
  @Throttle(CLIENT_CONFIG_THROTTLE)
  @Get('client')
  async getClientConfig(
    @Query() query: ClientConfigQueryDto,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<{ data: ClientConfigView } | undefined> {
    const { data, etag } = await this.view.build(
      query.build,
      query.lang ?? Language.ENGLISH,
    );
    void reply.header('ETag', etag);
    void reply.header('Cache-Control', 'no-cache');
    if (etagMatches(req.headers['if-none-match'], etag)) {
      void reply.status(304);
      return undefined;
    }
    return { data };
  }
}
