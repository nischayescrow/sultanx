import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import * as z from 'zod';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { NotifSegmentRequestsService } from './notif-segment-requests.service';

const { LIVE_OPS, DESIGN, MARKETING, VIEWER, LEAD } = UserRole;
const text = (max: number) => z.string().trim().min(1).max(max);
const requestBody = z.strictObject({
  name: text(80),
  logic: text(500),
  use: z.string().trim().max(200).nullable().optional(),
  reason: text(500),
});

/**
 * BF34b NEW-15 · Notifications › Segments (ADM-27): "Request new segment
 * (ticket to analytics)". The page is read by every role but SUPPORT / QA;
 * requests come from the roles that build sends (LIVE_OPS, MARKETING,
 * DESIGN, LEAD) and ADMIN; audited; emailed to analytics.
 */
@Controller('v1/admin')
export class NotifSegmentRequestsController {
  constructor(private readonly service: NotifSegmentRequestsService) {}

  @AdminOnly(LIVE_OPS, MARKETING, DESIGN, LEAD)
  @Post('segments/requests')
  async create(@Req() req: FastifyRequest, @Body() body: unknown) {
    if (req.staffRole === undefined) throw new ForbiddenException();
    return {
      data: await this.service.create(parseBody(requestBody, body ?? {}), {
        actorId: req.user ?? null,
        role: req.staffRole,
      }),
    };
  }

  @AdminRead(LIVE_OPS, DESIGN, MARKETING, VIEWER, LEAD)
  @Get('segments/requests')
  async list() {
    return { data: await this.service.list() };
  }
}
