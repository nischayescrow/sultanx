import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { AbAdminService, type AbStaff } from './ab-admin.service';
import {
  approvalBody,
  autostopArmBody,
  autostopRuleBody,
  decisionBody,
  expIdParam,
  planBody,
  rolloutBody,
  specBody,
} from './dto/ab-admin.dto';

/**
 * M26 A/B governance (ADM-30…38; Maulik §65 M2). Reads: ADMIN, LIVE_OPS,
 * DESIGN, LEAD. Writes reach the service for those roles, which then checks
 * the `ab_roles` list of the action (create / edit / approve). None of these
 * routes writes the `ab` key: state, traffic and params change only through
 * `config/admin/ab` (T35, approval + audit). Writes are audited.
 */
@Controller('ab/admin')
export class AbAdminController {
  constructor(private readonly service: AbAdminService) {}

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get('experiments')
  async list() {
    return { data: await this.service.list() };
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get('experiments/:expId')
  async detail(@Param('expId') expId: string) {
    return { data: await this.service.detail(parseBody(expIdParam, expId)) };
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get('experiments/:expId/collisions')
  async collisions(@Param('expId') expId: string) {
    return {
      data: await this.service.collisionsOf(parseBody(expIdParam, expId)),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Put('experiments/:expId/spec')
  async spec(
    @Req() req: FastifyRequest,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return {
      data: await this.service.saveSpec(
        parseBody(expIdParam, expId),
        parseBody(specBody, body),
        staffOf(req),
      ),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Put('experiments/:expId/plan')
  async plan(
    @Req() req: FastifyRequest,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return {
      data: await this.service.shiftPlan(
        parseBody(expIdParam, expId),
        parseBody(planBody, body),
        staffOf(req),
      ),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Post('experiments/:expId/approvals')
  @HttpCode(HttpStatus.OK)
  async approve(
    @Req() req: FastifyRequest,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return {
      data: await this.service.review(
        parseBody(expIdParam, expId),
        parseBody(approvalBody, body),
        staffOf(req),
      ),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Put('experiments/:expId/autostop')
  async arm(
    @Req() req: FastifyRequest,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return {
      data: await this.service.arm(
        parseBody(expIdParam, expId),
        parseBody(autostopArmBody, body).armed,
        staffOf(req),
      ),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Post('experiments/:expId/decision')
  async decide(
    @Req() req: FastifyRequest,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return {
      data: await this.service.decide(
        parseBody(expIdParam, expId),
        parseBody(decisionBody, body),
        staffOf(req),
      ),
    };
  }

  /** BF34a #15 Rollout Control: promote / halt / resume a shipped winner (`ab_roles.ramp`). */
  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Post('experiments/:expId/rollout')
  @HttpCode(HttpStatus.OK)
  async rollout(
    @Req() req: FastifyRequest,
    @Param('expId') expId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return {
      data: await this.service.rollout(
        parseBody(expIdParam, expId),
        parseBody(rolloutBody, body),
        staffOf(req),
      ),
    };
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get('decisions')
  async decisions(@Query('q') q?: string) {
    return {
      data: await this.service.decisions(
        typeof q === 'string' ? q.slice(0, 100) : undefined,
      ),
    };
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get('autostop-rules')
  async rules() {
    return { data: await this.service.autostopRules() };
  }

  /** BF34a NEW-12: ADMIN only (Data is not a staff role yet). */
  @AdminOnly()
  @Put('autostop-rules/:ruleId')
  async rule(
    @Req() req: FastifyRequest,
    @Param('ruleId') ruleId: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = parseBody(autostopRuleBody, body);
    return {
      data: await this.service.updateAutostopRule(
        ruleId.slice(0, 40),
        { threshold: parsed.threshold, action: parsed.action },
        staffOf(req),
        parsed.reason,
      ),
    };
  }
}

function staffOf(req: FastifyRequest): AbStaff {
  // AdminGuard sets the role before the handler runs.
  if (req.staffRole === undefined) throw new ForbiddenException();
  return { actorId: req.user ?? null, role: req.staffRole };
}
