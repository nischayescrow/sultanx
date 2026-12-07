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
import { UserRole } from '../user/schemas/user.schema';
import { PlayerReportService } from './player-report.service';
import {
  CreateCrewReportDto,
  CreateReportDto,
  DismissReportCaseDto,
  ReportCaseQueryDto,
} from './dto/player-report.dto';

@Controller('reports')
export class PlayerReportController {
  constructor(private readonly reports: PlayerReportService) {}

  /** SOC-10a Send report: lands in the moderation queue (ADM-18). */
  @Post()
  @HttpCode(HttpStatus.OK)
  create(@Req() req: FastifyRequest, @Body() body: CreateReportDto) {
    if (!req.user) throw new UnauthorizedException();
    return this.reports.submit(
      req.user,
      body.player_id,
      body.reason,
      body.surface,
      body.match_id ?? null,
    );
  }

  /**
   * M21 round 2 · SOC-14c Send report on a crew (Crew System R18): the same
   * queue (ADM-18a), as a crew case.
   */
  @Post('crew')
  @HttpCode(HttpStatus.OK)
  createCrew(@Req() req: FastifyRequest, @Body() body: CreateCrewReportDto) {
    if (!req.user) throw new UnauthorizedException();
    return this.reports.submitCrew(req.user, body.crew_id, body.reason);
  }

  /** ADM-18a Reports queue (Support + Admin). */
  @AdminRead(UserRole.SUPPORT)
  @Get('admin')
  list(@Query() q: ReportCaseQueryDto) {
    return this.reports.listCases({
      status: q.status,
      reason: q.reason,
      page: q.page ?? 1,
      limit: q.limit ?? 50,
    });
  }

  /** ADM-18b Report case. */
  @AdminRead(UserRole.SUPPORT)
  @Get('admin/:caseId')
  get(@Param('caseId') caseId: string) {
    return this.reports.getCase(caseId);
  }

  /** ADM-18b Dismiss (no action on the account). */
  @AdminOnly(UserRole.SUPPORT)
  @Post('admin/:caseId/dismiss')
  @HttpCode(HttpStatus.OK)
  dismiss(
    @Req() req: FastifyRequest,
    @Param('caseId') caseId: string,
    @Body() body: DismissReportCaseDto,
  ) {
    if (!req.user) throw new UnauthorizedException();
    return this.reports.dismiss(caseId, req.user, body.note);
  }
}
