import {
  Controller,
  Get,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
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
import { AbService, type AbUserAssignments } from './ab.service';

/** Public, so limited per IP. Clients fetch at boot, on resume and every 5 minutes. */
const CLIENT_CONFIG_THROTTLE = {
  short: { limit: 10, ttl: 1000 },
  default: { limit: 120, ttl: 60_000 },
};

@Controller('config')
export class RemoteConfigController {
  constructor(
    private readonly view: ClientConfigViewService,
    private readonly ab: AbService,
  ) {}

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
      query.platform,
    );
    void reply.header('ETag', etag);
    void reply.header('Cache-Control', 'no-cache');
    if (etagMatches(req.headers['if-none-match'], etag)) {
      void reply.status(304);
      return undefined;
    }
    return { data };
  }

  /**
   * The signed-in user's A/B variants and params (P1 T37; A/B API
   * `/v1/exp/config`). Assignment is server-side; nothing the client sends
   * changes it. No age flag exists yet, so LY-03 tests exclude everyone.
   */
  @Get('experiments')
  async getExperiments(
    @Req() req: FastifyRequest,
  ): Promise<{ data: AbUserAssignments }> {
    if (!req.user) throw new UnauthorizedException();
    return { data: await this.ab.assignmentsFor(req.user, { minor: null }) };
  }
}
