import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Body,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ProfileService } from './profile.service';
import {
  ProfileHistoryQueryDto,
  ProfileNameCheckQueryDto,
  ProfileRenameDto,
  ProfileStatsQueryDto,
} from './dto/profile.dto';

/** Profile, Statistics and Match History (M09: SOC-01…04, 06, 07, ECO-03), Username change (STO-27). */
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

  /** STO-27: change your Username with one Rename Card. */
  @Post('rename')
  @HttpCode(HttpStatus.OK)
  rename(@Req() req: FastifyRequest, @Body() body: ProfileRenameDto) {
    if (!req.user) throw new UnauthorizedException();
    return this.profiles.rename(req.user, body.username);
  }

  /** INV-07 My names: active + saved names, next free switch (Auth #22-24). */
  @Get('names')
  @HttpCode(HttpStatus.OK)
  names(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return this.profiles.myNames(req.user);
  }

  /**
   * INV-07 live check while typing (Garage #10): would this name pass Rename now?
   * Read only, no card used; the same rules and order as `POST /profile/rename`.
   */
  @Get('names/available')
  @HttpCode(HttpStatus.OK)
  nameAvailable(
    @Req() req: FastifyRequest,
    @Query() query: ProfileNameCheckQueryDto,
  ) {
    if (!req.user) throw new UnauthorizedException();
    return this.profiles.nameAvailability(req.user, query.username);
  }

  /** INV-07: make a saved name active again, free once every 7 days. */
  @Post('names/switch')
  @HttpCode(HttpStatus.OK)
  switchName(@Req() req: FastifyRequest, @Body() body: ProfileRenameDto) {
    if (!req.user) throw new UnauthorizedException();
    return this.profiles.switchName(req.user, body.username);
  }

  /** Mini-Card / profile read model by 10-digit Player ID; 404 PROFILE_UNAVAILABLE = SOC-04. */
  @Get(':playerId')
  @HttpCode(HttpStatus.OK)
  profile(@Req() req: FastifyRequest, @Param('playerId') playerId: string) {
    if (!req.user) throw new UnauthorizedException();
    return this.profiles.getProfile(req.user, playerId);
  }

  /** Another Captain's Match History, read-only (Stats & History #7, SOC-03g–i): last 50 of one mode and source. */
  @Get(':playerId/history')
  @HttpCode(HttpStatus.OK)
  playerHistory(
    @Req() req: FastifyRequest,
    @Param('playerId') playerId: string,
    @Query() query: ProfileHistoryQueryDto,
  ) {
    if (!req.user) throw new UnauthorizedException();
    return this.profiles.getPlayerHistory(
      req.user,
      playerId,
      query.mode,
      query.source,
    );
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
