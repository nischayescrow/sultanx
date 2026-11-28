import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { MatchTicketGuard } from '@/modules/match/match-ticket.guard';
import type { MatchTicketRequest } from '@/modules/match/match-ticket.guard';
import { TelemetryService } from './telemetry.service';
import type { TelemetryAck, TelemetryHead } from './telemetry.service';

/** Decoded JSON size: the header when present, else the re-serialised body. */
function bodyBytes(req: MatchTicketRequest, body: unknown): number {
  const header = Number(req.headers['content-length']);
  if (Number.isFinite(header) && header > 0) return header;
  return Buffer.byteLength(JSON.stringify(body ?? null));
}

/** `POST /matches/:id/telemetry`: 20 Hz batches every ≤ 5 s (P1 plan §2.1). */
@Controller('matches')
export class TelemetryController {
  constructor(private readonly telemetry: TelemetryService) {}

  @Post(':id/telemetry')
  @HttpCode(HttpStatus.OK)
  @UseGuards(MatchTicketGuard)
  async ingest(
    @Req() req: MatchTicketRequest,
    @Body() body: unknown,
  ): Promise<{ data: TelemetryAck }> {
    if (!req.matchTicket) throw new UnauthorizedException();
    return {
      data: await this.telemetry.ingest(
        req.matchTicket,
        body,
        bodyBytes(req, body),
      ),
    };
  }

  /** BF22: the caller's chain head, for a relaunched app resuming after a rejoin. */
  @Get(':id/telemetry/head')
  @UseGuards(MatchTicketGuard)
  async head(@Req() req: MatchTicketRequest): Promise<{ data: TelemetryHead }> {
    if (!req.matchTicket) throw new UnauthorizedException();
    return { data: await this.telemetry.head(req.matchTicket) };
  }
}
