import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import {
  AnalyticsIdentityService,
  type AnalyticsClientReportResult,
} from './analytics-identity.service';
import { AnalyticsClientDto } from './dto/analytics-client.dto';
import { AdminRead } from '@/common/decorators/admin-only.decorator';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { AbExposureReportService } from './ab-exposure-report.service';
import type { ExposureReport } from './ab-exposure-report';
import {
  AbClientExposureService,
  type AbClientExposureResult,
  type AbClientExposures,
} from './ab-client-exposure.service';
import { AbExposureDto } from './dto/ab-exposure.dto';

/** M25: the client's GA4 identity for the server → GA4 transport. */
@Controller('analytics')
export class AnalyticsController {
  constructor(
    private readonly identity: AnalyticsIdentityService,
    private readonly exposures: AbExposureReportService,
    private readonly clientExposures: AbClientExposureService,
  ) {}

  /** Sent at login / session start; `ua_source` is stored the first time only. */
  @Post('client')
  @HttpCode(HttpStatus.OK)
  async client(
    @Req() req: FastifyRequest,
    @Body() body: AnalyticsClientDto,
  ): Promise<{ data: AnalyticsClientReportResult }> {
    if (!req.user) throw new UnauthorizedException();
    return { data: await this.identity.report(req.user, body) };
  }

  /**
   * BF26: EV-039 at a client exposure point (A/B API `/v1/exp/exposure`,
   * server-verified). Fires once per Captain per experiment; returns the
   * Captain's arm and the new `ab_group` user property.
   */
  @Post('exposure')
  @HttpCode(HttpStatus.OK)
  async exposure(
    @Req() req: FastifyRequest,
    @Body() body: AbExposureDto,
  ): Promise<{ data: AbClientExposureResult }> {
    if (!req.user) throw new UnauthorizedException();
    return { data: await this.clientExposures.expose(req.user, body.exp_id) };
  }

  /** BF26: this Captain's exposures (apply an arm only once exposed) + `ab_group`. */
  @Get('exposures')
  @HttpCode(HttpStatus.OK)
  async myExposures(
    @Req() req: FastifyRequest,
  ): Promise<{ data: AbClientExposures }> {
    if (!req.user) throw new UnauthorizedException();
    return { data: await this.clientExposures.list(req.user) };
  }

  /**
   * ADM-33 / 35 (M26): EV-039 exposures per arm (all-time + last 7 UTC days)
   * and the SRM check for every experiment in the live `ab` key. Read only,
   * not audited.
   */
  @Get('admin/ab-exposures')
  @AdminRead(UserRole.LIVE_OPS, UserRole.DESIGN, UserRole.LEAD)
  @HttpCode(HttpStatus.OK)
  async abExposures(): Promise<{ data: ExposureReport }> {
    return { data: await this.exposures.report() };
  }
}
