import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { ConfigAdminService, type StaffActor } from './config-admin.service';
import {
  historyQuery,
  payloadBody,
  reasonOnlyBody,
  rollbackBody,
  versionParam,
} from './dto/config-admin.schemas';

/**
 * Generic config admin API (T35), `config/admin/:key`. Every write (incl.
 * validate and approve) writes an audit row; reads do not (AdminRead).
 * Reads: ADMIN, LIVE_OPS, DESIGN and LEAD. Writes: the key's registry
 * editors (checked per key); `ab` per action from `ab_roles` (M26 §65 M1),
 * which is why LEAD reaches the write routes. Approve: LEAD and ADMIN, or
 * `ab_roles.approve` for `ab` (checked in the service).
 * MARKETING, VIEWER and SUPPORT get 403 everywhere (M26a: no game rights).
 * Maintenance and version-policy edits keep their own routes
 * (`AppStatusAdminController`); static paths there win over `:key`.
 */
@Controller('config/admin')
export class ConfigAdminController {
  constructor(private readonly service: ConfigAdminService) {}

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get()
  async list() {
    return { data: await this.service.listKeys() };
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get(':key')
  async get(@Param('key') key: string) {
    return { data: await this.service.getKey(key) };
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get(':key/history')
  async history(
    @Param('key') key: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.service.history(key, parseBody(historyQuery, query ?? {}));
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get(':key/versions/:version')
  async version(@Param('key') key: string, @Param('version') version: string) {
    return {
      data: await this.service.version(key, parseBody(versionParam, version)),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Post(':key/validate')
  @HttpCode(HttpStatus.OK)
  async validate(
    @Param('key') key: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = parseBody(payloadBody, body);
    return { data: await this.service.validate(key, parsed.payload) };
  }

  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Post(':key/drafts')
  async draft(
    @Req() req: FastifyRequest,
    @Param('key') key: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = parseBody(payloadBody, body);
    return {
      data: await this.service.createDraft(
        key,
        parsed.payload,
        actorOf(req, parsed.reason),
        parsed.base_version,
      ),
    };
  }

  @AdminOnly(UserRole.LEAD, UserRole.LIVE_OPS, UserRole.DESIGN)
  @Post(':key/versions/:version/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @Req() req: FastifyRequest,
    @Param('key') key: string,
    @Param('version') version: string,
    @Body() body?: Record<string, unknown>,
  ) {
    const parsed = parseBody(reasonOnlyBody, body);
    return {
      data: await this.service.approve(
        key,
        parseBody(versionParam, version),
        actorOf(req, parsed?.reason),
      ),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Post(':key/versions/:version/activate')
  @HttpCode(HttpStatus.OK)
  async activate(
    @Req() req: FastifyRequest,
    @Param('key') key: string,
    @Param('version') version: string,
    @Body() body?: Record<string, unknown>,
  ) {
    const parsed = parseBody(reasonOnlyBody, body);
    return {
      data: await this.service.activate(
        key,
        parseBody(versionParam, version),
        actorOf(req, parsed?.reason),
        parsed?.base_version,
      ),
    };
  }

  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Post(':key/rollback')
  @HttpCode(HttpStatus.OK)
  async rollback(
    @Req() req: FastifyRequest,
    @Param('key') key: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = parseBody(rollbackBody, body);
    return {
      data: await this.service.rollback(
        key,
        parsed.version,
        actorOf(req, parsed.reason),
        parsed.base_version,
      ),
    };
  }
}

function actorOf(req: FastifyRequest, reason?: string): StaffActor {
  // AdminGuard sets the role before the handler runs.
  if (req.staffRole === undefined) throw new ForbiddenException();
  return {
    actorId: req.user ?? null,
    reason: reason ?? null,
    role: req.staffRole,
  };
}
