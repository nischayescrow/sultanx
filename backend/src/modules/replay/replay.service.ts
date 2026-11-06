import {
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { GamemodeService } from '@/modules/gamemode/gamemode.service';
import type { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { MatchRepository } from '@/modules/match/repositories/match.repository';
import { MatchPlayerDataService } from '@/modules/match-player-data/match-player-data.service';
import { MatchTelemetryRepository } from '@/modules/telemetry/repositories/match-telemetry.repository';
import {
  buildTrack,
  expired,
  observedTrack,
  refusal,
  REPLAY_ERRORS,
  REPLAY_HISTORY_LIMIT,
  REPLAY_TICK_HZ,
  type BatchLike,
} from './replay.rules';
import type { ReplayCar, ReplayView } from './types/replay.types';

/**
 * Replay viewer data (G08, Replay & Spectator #1–5, SOC-08, PST-21). Owner
 * only: the caller played the match and it is still in their last 50 of
 * that mode and source (Stats & History #2 / #6) and within 30 days of its
 * end (Replay #2). Data = the match's stored telemetry; once its batches
 * are gone the replay is `gone` (SOC-08c), like a match out of the window.
 */
@Injectable()
export class ReplayService {
  constructor(
    @Inject(forwardRef(() => MatchRepository))
    private readonly matches: MatchRepository,
    private readonly telemetry: MatchTelemetryRepository,
    @Inject(forwardRef(() => MatchPlayerDataService))
    private readonly playerData: MatchPlayerDataService,
    @Inject(forwardRef(() => GamemodeService))
    private readonly gamemodes: GamemodeService,
    private readonly clock: ClockService,
  ) {}

  async replay(userId: string, matchId: string): Promise<ReplayView> {
    const match = Types.ObjectId.isValid(matchId)
      ? await this.matches.findById(matchId)
      : null;
    const me = match?.participants.find((p) => String(p.userId) === userId);
    if (!match || !me) {
      throw new NotFoundException({
        statusCode: 404,
        code: REPLAY_ERRORS.REPLAY_NOT_FOUND,
        message: 'Replay not found',
      });
    }
    const why = refusal(match.mode, me.settlement?.state ?? null);
    if (why) {
      throw new HttpException(
        {
          statusCode: 409,
          code: REPLAY_ERRORS.REPLAY_NOT_AVAILABLE,
          message: 'No replay for this match',
          reason: why,
        },
        409,
      );
    }

    const base = {
      match_id: matchId,
      mode: match.mode,
      friendly: match.roomKind === 'custom',
      started_at: match.startedAt?.getTime() ?? null,
      tick_hz: REPLAY_TICK_HZ,
    };
    // Replay #2: 30 days, or the last 50 of the mode and source — whichever ends first
    if (
      expired(match.endedAt, match.startedAt, this.clock.now()) ||
      !(await this.inLastFifty(userId, match.mode, match.roomKind, matchId))
    ) {
      return { ...base, state: 'gone', ticks: 0, cars: [] };
    }

    const oidMatch = new Types.ObjectId(matchId);
    const bySlot = new Map<number, BatchLike[]>();
    for (const p of match.participants) {
      bySlot.set(p.slot, await this.telemetry.findForSlot(oidMatch, p.slot));
    }
    const all = [...bySlot.values()].flat();
    // The caller's settled standings hold every slot's server points and
    // place, bots included (the same numbers as their result screen).
    const standing = new Map(
      (me.settlement?.result?.standings ?? []).map((s) => [s.slot, s]),
    );
    const cars: ReplayCar[] = [];
    let ticks = 0;
    for (const r of [...match.roster].sort((a, b) => a.slot - b.slot)) {
      const p = match.participants.find((x) => x.slot === r.slot);
      const own = p ? buildTrack(bySlot.get(r.slot) ?? []) : null;
      const seen = own ? null : observedTrack(all, r.slot);
      if (own) ticks = Math.max(ticks, own.t0 + own.track.px.length);
      if (seen) ticks = Math.max(ticks, seen.tick[seen.tick.length - 1] + 1);
      cars.push({
        slot: r.slot,
        player_id: r.player_id,
        username: r.display_name,
        me: !!p && String(p.userId) === userId,
        bot: !p,
        car_id: p?.carInstanceId ?? null,
        position:
          standing.get(r.slot)?.position ?? p?.settlement?.position ?? null,
        drift_pts:
          standing.get(r.slot)?.drift_points ??
          p?.validation?.drift_points ??
          null,
        t0: own?.t0 ?? null,
        track: own?.track ?? null,
        observed: seen,
      });
    }
    if (!cars.some((c) => c.me && c.track)) {
      // Our own batches expired (30-day TTL): nothing left to play.
      return { ...base, state: 'gone', ticks: 0, cars: [] };
    }
    return { ...base, state: 'ok', ticks, cars };
  }

  /** Replay #2: the match is still one of the caller's last 50 (mode + source). */
  private async inLastFifty(
    userId: string,
    mode: string,
    roomKind: string,
    matchId: string,
  ): Promise<boolean> {
    let gameModeId: string;
    try {
      const gm = await this.gamemodes.findByCode(mode as GameModeCode, true);
      gameModeId = String(gm._id);
    } catch {
      return false;
    }
    const rows = await this.playerData.findProfileRows(userId, gameModeId, {
      rooms: roomKind === 'custom' ? 'custom' : 'matchmaking',
      limit: REPLAY_HISTORY_LIMIT,
    });
    return rows.some((r) => r.matchId === matchId);
  }
}
