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
import * as z from 'zod';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { DesignChangeService } from './design-change.service';
import { DESIGN_CHANGE_STATUSES } from './schemas/design-change-request.schema';

const text = (max: number) => z.string().trim().min(1).max(max);
const createBody = z.strictObject({
  gdd_doc: text(120),
  gdd_rule: text(200),
  change: text(2000),
  reason: text(1000),
  source_page: z
    .string()
    .trim()
    .regex(/^ADM-\d{2}[a-z]?$/)
    .nullable()
    .optional(),
});
const statusBody = z.strictObject({
  status: z.enum(DESIGN_CHANGE_STATUSES.filter((s) => s !== 'submitted')),
  reason: z.string().trim().max(1000).nullable().optional(),
});
const listQuery = z.strictObject({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

/**
 * BF34b NEW-6 · ADM-45 "Propose a design change" (Ashish 2026-11-30 #5).
 * - Propose: LIVE_OPS, DESIGN, LEAD (the roles that read the config pages)
 *   and ADMIN; audited; emails Ashish. It never edits the GDD or config.
 * - List (Maulik §108 #6): everyone with ADM-45 access views it
 *   (LIVE_OPS, DESIGN, LEAD and ADMIN).
 * - Status (Ashish 2026-12-01 row 12): DESIGN (Ashish) only; the service
 *   refuses ADMIN too. Audited.
 * MARKETING, VIEWER, SUPPORT and QA get 403.
 */
@Controller('design-change/admin')
export class DesignChangeController {
  constructor(private readonly service: DesignChangeService) {}

  @AdminOnly(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Post()
  async create(
    @Req() req: FastifyRequest,
    @Body() body: Record<string, unknown>,
  ) {
    if (req.staffRole === undefined) throw new ForbiddenException();
    return {
      data: await this.service.create(parseBody(createBody, body ?? {}), {
        actorId: req.user ?? null,
        role: req.staffRole,
      }),
    };
  }

  @AdminOnly(UserRole.DESIGN)
  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  async setStatus(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    if (req.staffRole === undefined) throw new ForbiddenException();
    return {
      data: await this.service.setStatus(
        id,
        parseBody(statusBody, body ?? {}),
        { actorId: req.user ?? null, role: req.staffRole },
      ),
    };
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get()
  async list(@Query() query: Record<string, unknown>) {
    return this.service.list(parseBody(listQuery, query ?? {}));
  }
}
