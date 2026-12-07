import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import * as z from 'zod';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { STAFF_ROLES } from '@/modules/user/schemas/user.schema';
import {
  NotifSegmentRequestsService,
  SEGMENT_REQUEST_MOVERS,
  SEGMENT_LIBRARY_ID,
} from './notif-segment-requests.service';

const text = (max: number) => z.string().trim().min(1).max(max);
const requestBody = z.strictObject({
  name: text(80),
  logic: text(500),
  use: z.string().trim().max(200).nullable().optional(),
  reason: text(500),
});
/** §108 #7: one step forward; the segment id only with In build. */
const moveBody = z.strictObject({
  // Maulik §109: Rejected (ADMIN only, reason required in the service).
  status: z.enum(['in_build', 'live', 'rejected']),
  segment_id: z.string().trim().regex(SEGMENT_LIBRARY_ID).nullable().optional(),
  reason: z.string().trim().max(500).nullable().optional(),
});

/**
 * BF34b NEW-15 · Notifications › Segments (ADM-27): "Request new segment
 * (ticket to analytics)". Open to every admin role (Maulik §103 #5): it only
 * files a ticket (emailed to analytics) and an audit row; no segment changes.
 */
@Controller('v1/admin')
export class NotifSegmentRequestsController {
  constructor(private readonly service: NotifSegmentRequestsService) {}

  @AdminOnly(...STAFF_ROLES)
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

  /**
   * Maulik §108 #7 (interim until Ashish answers §68): only ADMIN (plus
   * `SEGMENT_REQUEST_MOVERS`) moves a request; audited.
   */
  @AdminOnly(...SEGMENT_REQUEST_MOVERS)
  @Post('segments/requests/:id/status')
  @HttpCode(HttpStatus.OK)
  async move(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return {
      data: await this.service.move(id, parseBody(moveBody, body ?? {}), {
        actorId: req.user ?? null,
      }),
    };
  }

  @AdminRead(...STAFF_ROLES)
  @Get('segments/requests')
  async list() {
    return { data: await this.service.list() };
  }
}
