import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AdminOnly,
  RequirePermission,
} from '@/common/access/access.decorators';
import { AuthService } from '@/modules/auth/auth.service';
import { AbVerdictDto } from './dto/ab-admin.dto';
import { AbAdminProxyService } from './ab-admin.service';

/**
 * M26 §65 M2: A/B governance (spec, variant notes, approvals, decision log,
 * auto-stop rules) on the game's `ab/admin` routes, with the caller's token.
 * The game checks roles per action (`ab_roles` config) and validates every
 * body. Test state changes and in-test ramps go through the config API (`ab`
 * key); shipping a winner goes through `rollout` (BF34a #15).
 */
@RequirePermission('liveops', 'read')
@Controller('admin/ab')
export class AbAdminController {
  constructor(
    private readonly ab: AbAdminProxyService,
    private readonly auth: AuthService,
  ) {}

  @Get('experiments')
  @HttpCode(HttpStatus.OK)
  list(@Req() req: Request) {
    return this.ab.get('/experiments', req);
  }

  @Get('experiments/:expId')
  @HttpCode(HttpStatus.OK)
  detail(@Req() req: Request, @Param('expId') expId: string) {
    return this.ab.get(`/experiments/${enc(expId)}`, req);
  }

  @Get('experiments/:expId/collisions')
  @HttpCode(HttpStatus.OK)
  collisions(@Req() req: Request, @Param('expId') expId: string) {
    return this.ab.get(`/experiments/${enc(expId)}/collisions`, req);
  }

  /** Builder save (create or edit per ab_roles; clears approvals). */
  @Put('experiments/:expId/spec')
  @HttpCode(HttpStatus.OK)
  saveSpec(
    @Req() req: Request,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.ab.put(`/experiments/${enc(expId)}/spec`, req, body);
  }

  /** Calendar: shift the planned dates. */
  @Put('experiments/:expId/plan')
  @HttpCode(HttpStatus.OK)
  shiftPlan(
    @Req() req: Request,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.ab.put(`/experiments/${enc(expId)}/plan`, req, body);
  }

  /** Review verdict: the reviewer's password is asked again (§65 M1, no 2FA). */
  @Post('experiments/:expId/approvals')
  @HttpCode(HttpStatus.OK)
  async review(
    @Req() req: Request,
    @Param('expId') expId: string,
    @Body() dto: AbVerdictDto,
  ) {
    await this.auth.assertPassword(req.user, dto.password);
    return this.ab.post(`/experiments/${enc(expId)}/approvals`, req, {
      decision: dto.decision,
      comment: dto.comment,
      ...(dto.reason ? { reason: dto.reason } : {}),
    });
  }

  @Put('experiments/:expId/autostop')
  @HttpCode(HttpStatus.OK)
  arm(
    @Req() req: Request,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.ab.put(`/experiments/${enc(expId)}/autostop`, req, body);
  }

  /** Decision Log entry (needed before `concluded` / `rolled_out`). */
  @Post('experiments/:expId/decision')
  @HttpCode(HttpStatus.CREATED)
  decide(
    @Req() req: Request,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.ab.post(`/experiments/${enc(expId)}/decision`, req, body);
  }

  /**
   * BF34a #15 Rollout Control (ADM-36): promote / halt / resume a shipped
   * winner. The game checks `ab_roles.ramp`, the tier ramp and the 24 h soak.
   */
  @Post('experiments/:expId/rollout')
  @HttpCode(HttpStatus.OK)
  rollout(
    @Req() req: Request,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.ab.post(`/experiments/${enc(expId)}/rollout`, req, body);
  }

  @Get('decisions')
  @HttpCode(HttpStatus.OK)
  decisions(@Req() req: Request, @Query('q') q?: string) {
    const qs = q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
    return this.ab.get(`/decisions${qs}`, req);
  }

  @Get('autostop-rules')
  @HttpCode(HttpStatus.OK)
  autostopRules(@Req() req: Request) {
    return this.ab.get('/autostop-rules', req);
  }

  /** NEW-12: editing an auto-stop rule is ADMIN only (the game checks it too). */
  @Put('autostop-rules/:ruleId')
  @AdminOnly()
  @HttpCode(HttpStatus.OK)
  updateRule(
    @Req() req: Request,
    @Param('ruleId') ruleId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.ab.put(`/autostop-rules/${enc(ruleId)}`, req, body);
  }
}

const enc = encodeURIComponent;
