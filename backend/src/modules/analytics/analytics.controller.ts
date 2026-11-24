import {
  Body,
  Controller,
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

/** M25: the client's GA4 identity for the server → GA4 transport. */
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly identity: AnalyticsIdentityService) {}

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
}
