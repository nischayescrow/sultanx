import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ClockService } from '../clock/clock.service';
import { GameModeCode } from '../gamemode/types/game-mode-code';
import { CustomRoom } from '../custom-room/schemas/custom-room.schema';
import { ROOM_MODES } from '../custom-room/types/custom-room.types';
import { Match } from '../match/schemas/match.schema';
import { MatchStatus, MATCH_MODES } from '../match/types/match.types';
import { MatchmakingEntry } from '../matchmaking/schemas/matchmaking-entry.schema';
import { QUEUE_MODES } from '../matchmaking/types/matchmaking.types';
import { PlaySession } from '../play-session/schemas/play-session.schema';
import { PLAY_SESSION_IDLE_MS } from '../play-session/types/play-session.types';

/** How long one count snapshot is served before the next read (ms). */
export const LIVE_COUNTS_TTL_MS = 15_000;

/** Live counts of one mode (ADM-03c "Turn off" impact preview). */
export interface ModeLiveCounts {
  mode: GameModeCode;
  /** Captains searching in the Auto Room queue (Drift Duel, Elimination only). */
  in_queue: number;
  /** Matches formed and waiting for their start (status `open`). */
  matches_forming: number;
  /** Matches running (status `live`), Auto + Custom + solo. */
  matches_running: number;
  /** Custom Rooms whose first match has not started (`waiting`). */
  custom_rooms_not_started: number;
  /** Custom Rooms with a match starting or running (`starting`, `live`). */
  custom_rooms_running: number;
}

/** ADM-03c / ADM-08b live counts. Counts only, no player data. */
export interface LiveCounts {
  /** When the counts were read (they are up to `ttl_s` old). */
  at: string;
  ttl_s: number;
  modes: ModeLiveCounts[];
  /** ADM-08b "Impact now". */
  totals: {
    /** Open play sessions seen in the last 30 min (Analytics play session). */
    active_sessions: number;
    in_queue: number;
    matches_running: number;
    /** Custom Rooms not closed (waiting, starting or live). */
    open_custom_rooms: number;
  };
}

/**
 * BF34a #1 (Maulik §97): live counts per mode plus global totals for the
 * ADM-03c mode-off preview and the ADM-08b emergency maintenance screen.
 * Read only. Every count uses an existing index (queue `mode_state`, match
 * `status_endedAt`, room `mode_state`, the open-session partial index) and
 * one snapshot is shared for `LIVE_COUNTS_TTL_MS`, so admin polling never
 * scans per request.
 */
@Injectable()
export class AdminLiveCountsService {
  private cache: { until: number; value: LiveCounts } | null = null;
  private inFlight: Promise<LiveCounts> | null = null;

  constructor(
    private readonly clock: ClockService,
    @InjectModel(MatchmakingEntry.name)
    private readonly queue: Model<MatchmakingEntry>,
    @InjectModel(Match.name)
    private readonly matches: Model<Match>,
    @InjectModel(CustomRoom.name)
    private readonly rooms: Model<CustomRoom>,
    @InjectModel(PlaySession.name)
    private readonly sessions: Model<PlaySession>,
  ) {}

  async counts(): Promise<{ data: LiveCounts }> {
    const now = this.clock.now().getTime();
    if (this.cache && this.cache.until > now) return { data: this.cache.value };
    this.inFlight ??= this.read().finally(() => {
      this.inFlight = null;
    });
    const value = await this.inFlight;
    this.cache = { until: now + LIVE_COUNTS_TTL_MS, value };
    return { data: value };
  }

  private async read(): Promise<LiveCounts> {
    const now = this.clock.now();
    const [queued, matches, rooms, activeSessions] = await Promise.all([
      this.queue
        .aggregate<{ _id: string; n: number }>([
          { $match: { state: 'searching', mode: { $in: [...QUEUE_MODES] } } },
          { $group: { _id: '$mode', n: { $sum: 1 } } },
        ])
        .exec(),
      this.matches
        .aggregate<{ _id: { mode: string; status: string }; n: number }>([
          {
            $match: { status: { $in: [MatchStatus.OPEN, MatchStatus.LIVE] } },
          },
          {
            $group: {
              _id: { mode: '$mode', status: '$status' },
              n: { $sum: 1 },
            },
          },
        ])
        .exec(),
      this.rooms
        .aggregate<{ _id: { mode: string; state: string }; n: number }>([
          {
            $match: {
              mode: { $in: [...ROOM_MODES] },
              state: { $in: ['waiting', 'starting', 'live'] },
            },
          },
          {
            $group: {
              _id: { mode: '$mode', state: '$state' },
              n: { $sum: 1 },
            },
          },
        ])
        .exec(),
      this.activeSessions(now),
    ]);
    return liveCountsOf(now, { queued, matches, rooms, activeSessions });
  }

  /**
   * Open sessions seen in the last 30 min. The open-session partial index
   * (`userId_1_open_unique`) holds only open rows; if it is missing (a fresh
   * database before index build) the plain count still answers.
   */
  private async activeSessions(now: Date): Promise<number> {
    const filter = {
      open: true,
      lastSeenAt: { $gte: new Date(now.getTime() - PLAY_SESSION_IDLE_MS) },
    };
    try {
      return await this.sessions
        .countDocuments(filter, { hint: 'userId_1_open_unique' })
        .exec();
    } catch {
      return this.sessions.countDocuments(filter).exec();
    }
  }
}

/** Pure part: the grouped rows → the per-mode view and the totals. */
export function liveCountsOf(
  now: Date,
  rows: {
    queued: Array<{ _id: string; n: number }>;
    matches: Array<{ _id: { mode: string; status: string }; n: number }>;
    rooms: Array<{ _id: { mode: string; state: string }; n: number }>;
    activeSessions: number;
  },
): LiveCounts {
  const codes = [...new Set<string>([...MATCH_MODES, ...ROOM_MODES])];
  const modes: ModeLiveCounts[] = codes.map((mode) => {
    const sum = <T extends { n: number }>(list: T[], ok: (r: T) => boolean) =>
      list.filter(ok).reduce((a, r) => a + r.n, 0);
    return {
      mode: mode as GameModeCode,
      in_queue: sum(rows.queued, (r) => r._id === mode),
      matches_forming: sum(
        rows.matches,
        (r) => r._id.mode === mode && r._id.status === MatchStatus.OPEN,
      ),
      matches_running: sum(
        rows.matches,
        (r) => r._id.mode === mode && r._id.status === MatchStatus.LIVE,
      ),
      custom_rooms_not_started: sum(
        rows.rooms,
        (r) => r._id.mode === mode && r._id.state === 'waiting',
      ),
      custom_rooms_running: sum(
        rows.rooms,
        (r) =>
          r._id.mode === mode &&
          (r._id.state === 'starting' || r._id.state === 'live'),
      ),
    };
  });
  const total = (pick: (m: ModeLiveCounts) => number) =>
    modes.reduce((a, m) => a + pick(m), 0);
  return {
    at: now.toISOString(),
    ttl_s: LIVE_COUNTS_TTL_MS / 1000,
    modes,
    totals: {
      active_sessions: rows.activeSessions,
      in_queue: total((m) => m.in_queue),
      matches_running: total((m) => m.matches_running),
      open_custom_rooms: total(
        (m) => m.custom_rooms_not_started + m.custom_rooms_running,
      ),
    },
  };
}
