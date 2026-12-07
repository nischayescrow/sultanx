import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import type { ConfigActor } from '@/modules/config/types/config.types';
import { MaintenanceService } from './maintenance.service';
import { VersionPolicyService } from './version-policy.service';
import {
  emergencyBody,
  parseBody,
  reasonBody,
  releaseBody,
  scheduleBody,
  versionPolicyPatchBody,
} from './dto/app-status-admin.schemas';

/**
 * Maintenance and version-policy editor API (P8.2.8, MV-R14): Admin and
 * Live-Ops only. Every change is a new audited config version (old → new,
 * who, when, reason). Bodies are validated with zod, so the global
 * class-validator pipe passes them through untouched.
 */
@Controller('config/admin')
export class AppStatusAdminController {
  constructor(
    private readonly maintenance: MaintenanceService,
    private readonly versionPolicy: VersionPolicyService,
  ) {}

  @AdminRead(UserRole.LIVE_OPS)
  @Get('app-status')
  async status() {
    const [versionPolicy, maintenance] = await Promise.all([
      this.versionPolicy.current(),
      this.maintenance.state(),
    ]);
    return { data: { version_policy: versionPolicy, maintenance } };
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Patch('version-policy')
  async updateVersionPolicy(
    @Req() req: FastifyRequest,
    @Body() body: Record<string, unknown>,
  ) {
    const patch = parseBody(versionPolicyPatchBody, body);
    return {
      data: await this.versionPolicy.update(patch, actorOf(req, patch.reason)),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Post('version-policy/releases')
  @HttpCode(HttpStatus.OK)
  async registerRelease(
    @Req() req: FastifyRequest,
    @Body() body: Record<string, unknown>,
  ) {
    const release = parseBody(releaseBody, body);
    return {
      data: await this.versionPolicy.registerRelease(
        release,
        actorOf(req, release.reason),
      ),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Post('maintenance/schedule')
  @HttpCode(HttpStatus.OK)
  async schedule(
    @Req() req: FastifyRequest,
    @Body() body: Record<string, unknown>,
  ) {
    const window = parseBody(scheduleBody, body);
    return {
      data: await this.maintenance.schedule(
        window,
        actorOf(req, window.reason),
      ),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Delete('maintenance/schedule')
  async cancelSchedule(
    @Req() req: FastifyRequest,
    @Body() body?: Record<string, unknown>,
  ) {
    const parsed = parseBody(reasonBody, body);
    return {
      data: await this.maintenance.cancelSchedule(actorOf(req, parsed?.reason)),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Post('maintenance/emergency')
  @HttpCode(HttpStatus.OK)
  async emergency(
    @Req() req: FastifyRequest,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = parseBody(emergencyBody, body);
    return {
      data: await this.maintenance.emergency(
        parsed,
        actorOf(req, parsed.reason),
      ),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Post('maintenance/end')
  @HttpCode(HttpStatus.OK)
  async end(
    @Req() req: FastifyRequest,
    @Body() body?: Record<string, unknown>,
  ) {
    const parsed = parseBody(reasonBody, body);
    return { data: await this.maintenance.end(actorOf(req, parsed?.reason)) };
  }
}

function actorOf(req: FastifyRequest, reason?: string): ConfigActor {
  return { actorId: req.user ?? null, reason: reason ?? null };
}
