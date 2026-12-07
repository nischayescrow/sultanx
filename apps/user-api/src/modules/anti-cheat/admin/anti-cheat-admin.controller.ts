import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { AntiCheatAdminService } from './anti-cheat-admin.service';
import {
  AntiCheatCountsQueryDto,
  AntiCheatDecisionDto,
  AntiCheatFlagQueryDto,
  AntiCheatSuspendDto,
} from './dto/anti-cheat-admin.dto';

/**
 * BF34a #12: ADM-19a anti-cheat queue + ADM-19b decisions (Anti-Cheat ›
 * Enforcement 11–16). Reads: Support + Admin (Customer Support: Support
 * reviews cases and appeals). Decisions: Admin only until Maulik confirms
 * Support's rights (Customer Support #9: Support makes no RC / RG
 * adjustments). Every decision needs `reason`; `@AdminOnly` writes the audit
 * row with it.
 */
@Controller('anti-cheat/admin')
export class AntiCheatAdminController {
  constructor(private readonly svc: AntiCheatAdminService) {}

  private uid(req: FastifyRequest): string {
    if (!req.user) throw new UnauthorizedException();
    return req.user;
  }

  /** NEW-8 per-layer defaults, read-only ("Default (config)"). */
  @AdminRead(UserRole.SUPPORT)
  @Get('layers')
  layers() {
    return this.svc.layers();
  }

  @AdminRead(UserRole.SUPPORT)
  @Get('flags')
  flags(@Query() q: AntiCheatFlagQueryDto) {
    return this.svc.list(q);
  }

  @AdminRead(UserRole.SUPPORT)
  @Get('counts')
  counts(@Query() q: AntiCheatCountsQueryDto) {
    return this.svc.counts(q);
  }

  @AdminRead(UserRole.SUPPORT)
  @Get('flags/:flagId')
  flag(@Param('flagId') flagId: string) {
    return this.svc.detail(flagId);
  }

  @AdminOnly()
  @Post('flags/:flagId/release')
  @HttpCode(HttpStatus.OK)
  release(
    @Req() req: FastifyRequest,
    @Param('flagId') flagId: string,
    @Body() dto: AntiCheatDecisionDto,
  ) {
    return this.svc.release(flagId, this.uid(req), dto.reason);
  }

  @AdminOnly()
  @Post('flags/:flagId/void')
  @HttpCode(HttpStatus.OK)
  void(
    @Req() req: FastifyRequest,
    @Param('flagId') flagId: string,
    @Body() dto: AntiCheatDecisionDto,
  ) {
    return this.svc.void(flagId, this.uid(req), dto.reason);
  }

  @AdminOnly()
  @Post('flags/:flagId/suspend')
  @HttpCode(HttpStatus.OK)
  suspend(
    @Req() req: FastifyRequest,
    @Param('flagId') flagId: string,
    @Body() dto: AntiCheatSuspendDto,
  ) {
    return this.svc.suspend(flagId, this.uid(req), dto);
  }

  @AdminOnly()
  @Post('flags/:flagId/reclaim')
  @HttpCode(HttpStatus.OK)
  reclaim(
    @Req() req: FastifyRequest,
    @Param('flagId') flagId: string,
    @Body() dto: AntiCheatDecisionDto,
  ) {
    return this.svc.reclaim(flagId, this.uid(req), dto.reason);
  }
}
