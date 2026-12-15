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
import { UserRole } from '@/modules/user/schemas/user.schema';
import { RANKED_MODES } from './ranked-activation.logic';
import { RankedActivationService } from './ranked-activation.service';

const modeParam = z.enum(RANKED_MODES);
/** The approval reason is required (it is the approval record). */
const activateBody = z.strictObject({
  reason: z.string().trim().min(1).max(500),
});

/**
 * BF34b NEW-2 · ADM-04 Ranked activation (Royal Chase, DHC Mini).
 * - Read: ADMIN, LIVE_OPS, DESIGN, LEAD (as the Lobby Config reads).
 * - Activate: LEAD only (Bilkesh approves, GMS #24; BF61 Lobby Config #11:
 *   ADMIN no longer, refused in the service); audited.
 * MARKETING, VIEWER, SUPPORT and QA get 403.
 */
@Controller('ranked-activation/admin')
export class RankedActivationController {
  constructor(private readonly service: RankedActivationService) {}

  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @Get()
  async overview() {
    return { data: await this.service.overview() };
  }

  @AdminOnly(UserRole.LEAD)
  @Post(':mode/activate')
  @HttpCode(HttpStatus.OK)
  async activate(
    @Req() req: FastifyRequest,
    @Param('mode') mode: string,
    @Body() body: Record<string, unknown>,
  ) {
    if (req.staffRole === undefined) throw new ForbiddenException();
    const parsed = parseBody(activateBody, body ?? {});
    return {
      data: await this.service.activate(parseBody(modeParam, mode), {
        actorId: req.user ?? null,
        role: req.staffRole,
        reason: parsed.reason,
      }),
    };
  }
}
