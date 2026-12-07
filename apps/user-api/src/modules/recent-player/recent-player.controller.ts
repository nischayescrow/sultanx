import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { RecentPlayerService } from './recent-player.service';
import type { FastifyRequest } from 'fastify';
import { AdminOnly } from '@/common/decorators/admin-only.decorator';

@Controller('recent-player')
export class RecentPlayerController {
  constructor(private readonly recentPlayerService: RecentPlayerService) {}

  /** Recent non-friend opponents with equipped profile fields for social UI. */
  @Get('list')
  @HttpCode(HttpStatus.OK)
  async getRecentPlayers(@Req() req: FastifyRequest) {
    if (!req.user) {
      throw new UnauthorizedException();
    }
    return await this.recentPlayerService.findAllRecentPlayers(req.user);
  }

  // TODO: remove it on production
  /** Dev helper: populate recent-player list from all other users. */
  @AdminOnly()
  @Get('seed')
  @HttpCode(HttpStatus.OK)
  seedPlayers(@Req() req: FastifyRequest) {
    if (!req.user) {
      throw new UnauthorizedException();
    }

    return this.recentPlayerService.seed(req.user);
  }
}
