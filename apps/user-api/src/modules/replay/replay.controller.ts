import {
  Controller,
  Get,
  Param,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ReplayService } from './replay.service';
import type { ReplayView } from './types/replay.types';

/** Replay viewer data (G08, SOC-08 / PST-21). See `docs/g08-replay-spectator-client-changes.md`. */
@Controller('replays')
export class ReplayController {
  constructor(private readonly replays: ReplayService) {}

  @Get(':matchId')
  async replay(
    @Req() req: FastifyRequest,
    @Param('matchId') matchId: string,
  ): Promise<{ data: ReplayView }> {
    if (!req.user) throw new UnauthorizedException();
    return { data: await this.replays.replay(req.user, matchId) };
  }
}
