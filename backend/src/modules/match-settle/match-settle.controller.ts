import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { BotService } from '@/modules/bot/bot.service';
import { MatchService } from '@/modules/match/match.service';
import { MatchTicketGuard } from '@/modules/match/match-ticket.guard';
import type { MatchTicketRequest } from '@/modules/match/match-ticket.guard';
import { MatchCutService, type CutResponse } from './match-cut.service';
import { MatchSettleService } from './match-settle.service';

/**
 * G01 match core routes beside the T13 lifecycle: live Elimination cuts
 * (T19), the bot traces the master renders (T16), and Training LXP today
 * (T23).
 */
@Controller()
export class MatchSettleController {
  constructor(
    private readonly cuts: MatchCutService,
    private readonly settle: MatchSettleService,
    private readonly matches: MatchService,
    private readonly bots: BotService,
  ) {}

  @Post('matches/:id/cuts/:window')
  @HttpCode(HttpStatus.OK)
  @UseGuards(MatchTicketGuard)
  async cut(
    @Req() req: MatchTicketRequest,
    @Param('window', ParseIntPipe) window: number,
  ): Promise<{ data: CutResponse }> {
    if (!req.matchTicket) throw new UnauthorizedException();
    return { data: await this.cuts.decide(req.matchTicket, window) };
  }

  /**
   * Cumulative drift points at each second of every AI slot (Q-1: the
   * server owns the bot's score; the master shows it on the HUD).
   */
  @Get('matches/:id/bot-trace')
  @UseGuards(MatchTicketGuard)
  async botTrace(
    @Req() req: MatchTicketRequest,
  ): Promise<{ data: { slot: number; points_per_s: number[] }[] }> {
    if (!req.matchTicket) throw new UnauthorizedException();
    const match = await this.matches.requireMatch(req.matchTicket.match_id);
    this.matches.requireParticipant(match, req.matchTicket);
    return {
      data: (match.bots ?? []).map((b) => ({
        slot: b.slot,
        points_per_s: this.bots.tracePointsPerSecond(
          b.seed,
          b.profile,
          match.durationS ?? 0,
          match.config.scoring_v,
        ),
      })),
    };
  }

  /** TR-R9/R11 + TR-06: today's Training LXP against the cap, and the all-time best drift. */
  @Get('training/today')
  async trainingToday(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return { data: await this.settle.trainingToday(req.user) };
  }
}
