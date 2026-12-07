import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { BotService } from '@/modules/bot/bot.service';
import { ClockService } from '@/modules/clock/clock.service';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { MatchService } from '@/modules/match/match.service';
import { MatchRepository } from '@/modules/match/repositories/match.repository';
import type {
  MatchCutRecord,
  TicketClaims,
} from '@/modules/match/types/match.types';
import { MatchStatus } from '@/modules/match/types/match.types';
import { ScoringService } from '@/modules/scoring/scoring.service';
import { TICK_MS } from '@/modules/scoring/scoring.types';
import { TelemetryService } from '@/modules/telemetry/telemetry.service';
import { decideElimination, type CutSlot } from './elimination-cuts';
import { eliminationLeaveTickOf } from './settle-plan';

/** P1 T19: how long a cut waits for every racing slot's batches to cover the window end. */
export const CUT_TIMEOUT_MS = 3_000;

export const CUT_ERRORS = {
  NOT_ELIMINATION: 'CUT_NOT_ELIMINATION',
  BAD_WINDOW: 'CUT_BAD_WINDOW',
  TOO_EARLY: 'CUT_TOO_EARLY',
  PENDING: 'CUT_PENDING',
} as const;

export interface CutResponse {
  window: number;
  end_tick: number;
  cut: number[];
  position: number | null;
  draw: boolean;
  match_over: boolean;
}

function view(c: MatchCutRecord): CutResponse {
  return {
    window: c.window,
    end_tick: c.end_tick,
    cut: c.cut,
    position: c.position,
    draw: c.draw,
    match_over: c.match_over,
  };
}

/**
 * Live Elimination cuts (P1 T19, Q-3: server-decided). At 2:00, 3:00, 4:00
 * and 5:00 any player calls `POST /matches/:id/cuts/:window`; the server
 * scores each slot's telemetry up to the cut (bots from their trace) and
 * cuts the lowest window score (ties all go, R16; all tied → draw, R17).
 * The first decision is stored and every later call gets the same answer.
 */
@Injectable()
export class MatchCutService {
  constructor(
    private readonly matches: MatchService,
    private readonly repo: MatchRepository,
    private readonly telemetry: TelemetryService,
    private readonly scoring: ScoringService,
    private readonly bots: BotService,
    private readonly clock: ClockService,
  ) {}

  async decide(claims: TicketClaims, window: number): Promise<CutResponse> {
    const match = await this.matches.requireMatch(claims.match_id);
    this.matches.requireParticipant(match, claims);
    if (match.mode !== GameModeCode.ELIMINATION) {
      throw new BadRequestException({
        statusCode: 400,
        code: CUT_ERRORS.NOT_ELIMINATION,
        message: 'Cuts are for Elimination only',
      });
    }
    const idx = match.windows.findIndex((w) => w.window === window);
    if (idx < 0) {
      throw new BadRequestException({
        statusCode: 400,
        code: CUT_ERRORS.BAD_WINDOW,
        message: 'Unknown window',
      });
    }
    const stored = (match.cuts ?? []).find((c) => c.window === window);
    if (stored) return view(stored);
    // The match already ended at an earlier cut (one left, or a draw).
    const over = (match.cuts ?? []).find((c) => c.match_over);
    if (over) return view(over);

    const win = match.windows[idx];
    const now = this.clock.now();
    const cutAt = match.startedAt
      ? match.startedAt.getTime() + win.end_tick * TICK_MS
      : Number.POSITIVE_INFINITY;
    if (match.status === MatchStatus.OPEN || now.getTime() < cutAt) {
      throw new ConflictException({
        statusCode: 409,
        code: CUT_ERRORS.TOO_EARLY,
        message: 'The window has not ended yet',
        retry_after_ms: Number.isFinite(cutAt)
          ? Math.max(0, Math.ceil(cutAt - now.getTime()))
          : null,
      });
    }

    const windows = match.windows.slice(0, idx + 1);
    const slots: CutSlot[] = [];
    let covered = true;
    for (const p of match.participants) {
      const timeline = await this.telemetry.loadSamples(match._id, p.slot, {
        from: 0,
        to: win.end_tick,
      });
      const ticks = timeline.samples.vx.length;
      const leaveTick = eliminationLeaveTickOf(match, p);
      if (leaveTick === null && timeline.tick_start + ticks < win.end_tick) {
        covered = false;
      }
      const score = this.scoring.scoreBatches(
        ticks > 0
          ? [
              {
                tick_start: timeline.tick_start,
                tick_count: ticks,
                samples: timeline.samples,
              },
            ]
          : [],
        { version: match.config.scoring_v, windows },
      );
      slots.push({
        slot: p.slot,
        windowQ: windows.map(
          (w) =>
            score.windows.find((x) => x.window === w.window)?.points_q ?? 0,
        ),
        leaveTick,
      });
    }
    for (const bot of match.bots ?? []) {
      const score = this.bots.traceScore(
        bot.seed,
        await this.bots.skillFor(match.config.snapshot_id, bot.profile),
        match.durationS ?? 0,
        windows,
        match.config.scoring_v,
      );
      slots.push({
        slot: bot.slot,
        windowQ: windows.map(
          (w) =>
            score.windows.find((x) => x.window === w.window)?.points_q ?? 0,
        ),
        leaveTick: null,
      });
    }
    if (!covered && now.getTime() < cutAt + CUT_TIMEOUT_MS) {
      throw new ConflictException({
        statusCode: 409,
        code: CUT_ERRORS.PENDING,
        message: 'Waiting for telemetry up to the cut',
        retry_after_ms: Math.ceil(cutAt + CUT_TIMEOUT_MS - now.getTime()),
      });
    }

    const decided = decideElimination(slots, windows, match.windows.length);
    const mine = decided.cuts.find((c) => c.window === window);
    const record: MatchCutRecord = mine
      ? { ...mine, decided_at: now }
      : {
          // Everyone else left before this cut: the match is over.
          window,
          end_tick: win.end_tick,
          cut: [],
          position: null,
          draw: decided.draw,
          match_over: true,
          decided_at: now,
        };
    const saved = await this.repo.pushCut(match._id, record);
    if (saved) return view(record);
    // Another call stored this window first: return that decision.
    const again = await this.matches.requireMatch(claims.match_id);
    return view((again.cuts ?? []).find((c) => c.window === window) ?? record);
  }
}
