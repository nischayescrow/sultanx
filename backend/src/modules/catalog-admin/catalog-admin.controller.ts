import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AdminOnly, AdminRead } from '@/common/decorators/admin-only.decorator';
import { parseBody } from '@/modules/app-status/dto/app-status-admin.schemas';
import { UserRole } from '@/modules/user/schemas/user.schema';
import {
  type CatalogActor,
  CatalogAdminService,
} from './catalog-admin.service';
import {
  changesQuery,
  checkBody,
  createBody,
  decideBody,
  editBody,
  listQuery,
  nextIdQuery,
  rejectBody,
} from './dto/catalog-admin.schemas';

/**
 * M26c · item catalog admin API (ADM-15 / 15b / 15c), called by the admin
 * website with the staff member's own token (M26 decision 1).
 *
 * - Reads: ADMIN, LIVE_OPS, LEAD, DESIGN (no audit row).
 * - Add / edit items: Live Ops (Lobby Config #31; ADMIN always passes).
 * - Price sign-off (approve / reject): Bilkesh = LEAD only (Lobby Config #11,
 *   BF61: ADMIN no longer); never the person who asked (checked in the service). The admin
 *   website re-asks the approver's password first.
 * - MARKETING, VIEWER, SUPPORT and players: 403 (M26a).
 * Every write has its audit row (ADM-39).
 */
@Controller('catalog/admin')
export class CatalogAdminController {
  constructor(private readonly service: CatalogAdminService) {}

  @AdminRead(UserRole.LIVE_OPS, UserRole.LEAD, UserRole.DESIGN)
  @Get('items')
  list(@Query() query: Record<string, unknown>) {
    return this.service.list(parseBody(listQuery, query ?? {}));
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.LEAD, UserRole.DESIGN)
  @Get('items/:code')
  async item(@Param('code') code: string) {
    return { data: await this.service.detail(code) };
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.LEAD, UserRole.DESIGN)
  @Get('next-id')
  nextId(@Query() query: Record<string, unknown>) {
    return { data: this.service.nextId(parseBody(nextIdQuery, query).prefix) };
  }

  /** ADM-15b Checks panel: nothing is written. */
  @AdminRead(UserRole.LIVE_OPS, UserRole.LEAD, UserRole.DESIGN)
  @Post('items/check')
  @HttpCode(HttpStatus.OK)
  check(@Body() body: Record<string, unknown>) {
    return this.service.check(parseBody(checkBody, body));
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Post('items')
  create(@Req() req: FastifyRequest, @Body() body: Record<string, unknown>) {
    return this.service.create(parseBody(createBody, body), actorOf(req));
  }

  @AdminOnly(UserRole.LIVE_OPS)
  @Patch('items/:code')
  edit(
    @Req() req: FastifyRequest,
    @Param('code') code: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.service.edit(code, parseBody(editBody, body), actorOf(req));
  }

  @AdminRead(UserRole.LIVE_OPS, UserRole.LEAD, UserRole.DESIGN)
  @Get('price-changes')
  changes(@Query() query: Record<string, unknown>) {
    return this.service.listChanges(parseBody(changesQuery, query ?? {}));
  }

  @AdminOnly(UserRole.LEAD)
  @Post('price-changes/:id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = parseBody(decideBody, body ?? {});
    return this.service.approve(id, actorOf(req), parsed.reason);
  }

  @AdminOnly(UserRole.LEAD)
  @Post('price-changes/:id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    const parsed = parseBody(rejectBody, body ?? {});
    return this.service.reject(id, actorOf(req), parsed.reason);
  }
}

function actorOf(req: FastifyRequest): CatalogActor {
  // AdminGuard sets the role before the handler runs.
  if (req.staffRole === undefined) throw new ForbiddenException();
  return { actorId: req.user ?? null, role: req.staffRole };
}
