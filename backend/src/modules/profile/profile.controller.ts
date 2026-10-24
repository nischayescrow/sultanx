import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ProfileService } from './profile.service';
import {
  ProfileHistoryQueryDto,
  ProfileStatsQueryDto,
} from './dto/profile.dto';

/** Profile, Statistics and Match History (M09: SOC-01…04, 06, 07, ECO-03). Read-only. */
@Controller('profile')
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  /** The caller's own Match History: last 50 of one mode and source (owner only). */
  @Get('history')
  @HttpCode(HttpStatus.OK)
  history(@Req() req: FastifyRequest, @Query() query: ProfileHistoryQueryDto) {
    if (!req.user) throw new UnauthorizedException();
    return this.profiles.getHistory(req.user, query.mode, query.source);
  }

  /** Mini-Card / profile read model by 10-digit Player ID; 404 PROFILE_UNAVAILABLE = SOC-04. */
  @Get(':playerId')
  @HttpCode(HttpStatus.OK)
  profile(@Req() req: FastifyRequest, @Param('playerId') playerId: string) {
    if (!req.user) throw new UnauthorizedException();
    return this.profiles.getProfile(req.user, playerId);
  }

  /** Public, read-only Statistics of one ranked mode, a season or All-Time. */
  @Get(':playerId/stats')
  @HttpCode(HttpStatus.OK)
  stats(
    @Req() req: FastifyRequest,
    @Param('playerId') playerId: string,
    @Query() query: ProfileStatsQueryDto,
  ) {
    if (!req.user) throw new UnauthorizedException();
    return this.profiles.getStats(playerId, query.mode, query.season);
  }
}
