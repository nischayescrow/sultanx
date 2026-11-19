import {
  Body,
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
import { ClubCarDto } from './club/club-car.dto';
import { ClubService } from './club/club.service';
import type {
  ClubAcceptView,
  ClubCarView,
  ClubLiveView,
  ClubSlotView,
  ClubView,
} from './club/club.types';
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
    private readonly club: ClubService,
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
      data: await Promise.all(
        (match.bots ?? []).map(async (b) => ({
          slot: b.slot,
          points_per_s: this.bots.tracePointsPerSecond(
            b.seed,
            await this.bots.skillFor(match.config.snapshot_id, b.profile),
            match.durationS ?? 0,
            match.config.scoring_v,
          ),
        })),
      ),
    };
  }

  /** G04: Drift Club room clock, the next Micro Challenge / Car Grab slots and today's RC. */
  @Get('matches/:id/club')
  @UseGuards(MatchTicketGuard)
  async clubView(@Req() req: MatchTicketRequest): Promise<{ data: ClubView }> {
    if (!req.matchTicket) throw new UnauthorizedException();
    return { data: await this.club.view(req.matchTicket) };
  }

  /** G04: a challenge's result after its end (ranked and paid once; 409 while pending). */
  @Post('matches/:id/club/slots/:slot')
  @HttpCode(HttpStatus.OK)
  @UseGuards(MatchTicketGuard)
  async clubSlot(
    @Req() req: MatchTicketRequest,
    @Param('slot', ParseIntPipe) slot: number,
  ): Promise<{ data: ClubSlotView }> {
    if (!req.matchTicket) throw new UnauthorizedException();
    return { data: await this.club.settleSlot(req.matchTicket, slot) };
  }

  /** MF9: ACCEPT on the 10 s LIVE CHALLENGE invite (Drift Club #15); only accepted Captains take part. */
  @Post('matches/:id/club/slots/:slot/accept')
  @HttpCode(HttpStatus.OK)
  @UseGuards(MatchTicketGuard)
  async clubAccept(
    @Req() req: MatchTicketRequest,
    @Param('slot', ParseIntPipe) slot: number,
  ): Promise<{ data: ClubAcceptView }> {
    if (!req.matchTicket) throw new UnauthorizedException();
    return { data: await this.club.accept(req.matchTicket, slot) };
  }

  /** G04: standings so far during a challenge (display only, ≈ 5 s behind; the result decides). */
  @Get('matches/:id/club/slots/:slot/live')
  @UseGuards(MatchTicketGuard)
  async clubLive(
    @Req() req: MatchTicketRequest,
    @Param('slot', ParseIntPipe) slot: number,
  ): Promise<{ data: ClubLiveView }> {
    if (!req.matchTicket) throw new UnauthorizedException();
    return { data: await this.club.live(req.matchTicket, slot) };
  }

  /** G04: a photo saved in photo mode (HUD-16) counts ACH-005 in public rooms. */
  @Post('matches/:id/club/photo')
  @HttpCode(HttpStatus.OK)
  @UseGuards(MatchTicketGuard)
  async clubPhoto(
    @Req() req: MatchTicketRequest,
  ): Promise<{ data: { counted: boolean; session_photos: number } }> {
    if (!req.matchTicket) throw new UnauthorizedException();
    return { data: await this.club.photo(req.matchTicket) };
  }

  /** G04: Exit / Enter / Lock / Unlock a car of the room (Drift Club #30–38): the server confirms, first Enter wins. */
  @Post('matches/:id/club/car')
  @HttpCode(HttpStatus.OK)
  @UseGuards(MatchTicketGuard)
  async clubCar(
    @Req() req: MatchTicketRequest,
    @Body() dto: ClubCarDto,
  ): Promise<{ data: ClubCarView }> {
    if (!req.matchTicket) throw new UnauthorizedException();
    return { data: await this.club.car(req.matchTicket, dto) };
  }

  /** TR-R9/R11 + TR-06: today's Training LXP against the cap, and the all-time best drift. */
  @Get('training/today')
  async trainingToday(@Req() req: FastifyRequest) {
    if (!req.user) throw new UnauthorizedException();
    return { data: await this.settle.trainingToday(req.user) };
  }
}
