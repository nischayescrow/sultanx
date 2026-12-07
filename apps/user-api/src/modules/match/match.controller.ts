import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { getContextLang } from '@/common/request-context/request-context';
import { MatchService } from './match.service';
import { MatchTicketGuard } from './match-ticket.guard';
import type { MatchTicketRequest } from './match-ticket.guard';
import { TicketRequestDto } from './dto/ticket-request.dto';
import { StartMatchDto } from './dto/start-match.dto';
import { FinishMatchDto } from './dto/finish-match.dto';
import type {
  FinishResponse,
  MatchResultView,
  RejoinResponse,
  StartResponse,
  TicketClaims,
  TicketResponse,
} from './types/match.types';

function claimsOf(req: MatchTicketRequest): TicketClaims {
  if (!req.matchTicket) throw new UnauthorizedException();
  return req.matchTicket;
}

/**
 * Match ticket + lifecycle (P1 plan §2.1). Every `:id` route needs the
 * access token and `X-Match-Ticket`; the result needs only the access token.
 */
@Controller('matches')
export class MatchController {
  constructor(private readonly matches: MatchService) {}

  @Post('tickets')
  @HttpCode(HttpStatus.OK)
  async ticket(
    @Req() req: FastifyRequest,
    @Body() body: TicketRequestDto,
  ): Promise<{ data: TicketResponse }> {
    if (!req.user) throw new UnauthorizedException();
    return {
      data: await this.matches.issueTicket(
        req.user,
        body,
        getContextLang(req.user),
      ),
    };
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  @UseGuards(MatchTicketGuard)
  async start(
    @Req() req: MatchTicketRequest,
    @Body() body: StartMatchDto,
  ): Promise<{ data: StartResponse }> {
    return { data: await this.matches.start(claimsOf(req), body.ai_fill) };
  }

  @Post(':id/rejoin')
  @HttpCode(HttpStatus.OK)
  @UseGuards(MatchTicketGuard)
  async rejoin(
    @Req() req: MatchTicketRequest,
  ): Promise<{ data: RejoinResponse }> {
    return { data: await this.matches.rejoin(claimsOf(req)) };
  }

  @Post(':id/finish')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(MatchTicketGuard)
  async finish(
    @Req() req: MatchTicketRequest,
    @Body() body: FinishMatchDto,
  ): Promise<{ data: FinishResponse }> {
    return { data: await this.matches.finish(claimsOf(req), body) };
  }

  @Get(':id/result')
  async result(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
  ): Promise<{ data: MatchResultView }> {
    if (!req.user) throw new UnauthorizedException();
    return { data: await this.matches.result(req.user, id) };
  }
}
