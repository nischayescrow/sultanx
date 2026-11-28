import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  PayloadTooLargeException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { RedisService } from '@/modules/redis/redis.service';
import { MatchService } from '@/modules/match/match.service';
import type { MatchRow } from '@/modules/match/repositories/match.repository';
import {
  MatchStatus,
  type TicketClaims,
} from '@/modules/match/types/match.types';
import { assembleTimeline } from '@/modules/scoring/drift-scorer';
import {
  batchHash,
  verifyBatchSignature,
} from '@/modules/scoring/contract/batch-signature';
import {
  SAMPLE_KEYS,
  TICK_HZ,
  TICK_MS,
  type Samples,
  type Timeline,
} from '@/modules/scoring/scoring.types';
import {
  IngestFlag,
  TELEMETRY_BODY_LIMIT_BYTES,
  TELEMETRY_RATE_PER_S,
  TELEMETRY_TTL_MS,
  TIME_DILATION_SLACK_TICKS,
} from './telemetry.constants';
import { TelemetryBatch, telemetryBatchSchema } from './telemetry.zod';
import {
  MatchTelemetryRepository,
  MatchTelemetryRow,
} from './repositories/match-telemetry.repository';

/** Contract `TelemetryAck`. */
export interface TelemetryAck {
  accepted: boolean;
  duplicate: boolean;
  next_seq: number;
  server_time: number;
}

/**
 * `GET /matches/:id/telemetry/head` (BF22): where this slot's chain stands,
 * so a relaunched app that lost its recorder continues it after a rejoin.
 */
export interface TelemetryHead {
  /** The seq the next batch must carry. */
  next_seq: number;
  /** `prev_hash` for that batch: the last accepted batch's hash, null before the first. */
  prev_hash: string | null;
  /** The tick right after the last accepted batch (a rejoin resumes later, at `resume_tick`). */
  next_tick: number;
  /** The last accepted batch's `hud.points_total` (0 if none): the running total to continue from. */
  points_total: number;
  server_time: number;
}

export const TELEMETRY_ERRORS = {
  INVALID: 'BATCH_INVALID',
  FOREIGN: 'BATCH_FOREIGN',
  TOO_LARGE: 'BATCH_TOO_LARGE',
  RATE_LIMITED: 'TELEMETRY_RATE_LIMITED',
  NOT_STARTED: 'MATCH_NOT_STARTED',
  CLOSED: 'MATCH_CLOSED',
  BAD_SIGNATURE: 'BAD_SIGNATURE',
  SEQ_GAP: 'SEQ_GAP',
  SEQ_CONFLICT: 'SEQ_CONFLICT',
  CHAIN_BROKEN: 'CHAIN_BROKEN',
  TICK_DISCONTINUITY: 'TICK_DISCONTINUITY',
  TICKS_OUT_OF_RANGE: 'TICKS_OUT_OF_RANGE',
  TICKS_FROM_FUTURE: 'TICKS_FROM_FUTURE',
} as const;

const body = (
  statusCode: number,
  code: string,
  message: string,
  extra = {},
) => ({
  statusCode,
  code,
  message,
  ...extra,
});

/**
 * Telemetry ingest (P1 T14, H-D1, AC-R5–R7): every batch is schema-checked,
 * HMAC-verified (JCS, RFC 8785), hash-chained per slot, seq- and
 * tick-continuous (gaps only across a rejoin) and bounded by server time.
 * Problems that look like tampering are rejected and flagged on the
 * participant for anti-cheat (T15).
 */
@Injectable()
export class TelemetryService {
  private readonly logger = new Logger(TelemetryService.name);

  constructor(
    private readonly repo: MatchTelemetryRepository,
    private readonly matches: MatchService,
    private readonly redis: RedisService,
    private readonly clock: ClockService,
  ) {}

  async ingest(
    claims: TicketClaims,
    raw: unknown,
    bodyBytes: number,
  ): Promise<TelemetryAck> {
    if (bodyBytes > TELEMETRY_BODY_LIMIT_BYTES) {
      throw new PayloadTooLargeException(
        body(413, TELEMETRY_ERRORS.TOO_LARGE, 'Telemetry body is over 64 KB'),
      );
    }
    await this.throttle(claims.user_id);

    const parsed = telemetryBatchSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequestException(
        body(400, TELEMETRY_ERRORS.INVALID, 'Invalid telemetry batch', {
          issues: parsed.error.issues.slice(0, 20).map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        }),
      );
    }
    const batch = parsed.data;
    if (
      batch.match_id !== claims.match_id ||
      batch.ticket_id !== claims.ticket_id ||
      batch.slot !== claims.slot
    ) {
      throw new ForbiddenException(
        body(403, TELEMETRY_ERRORS.FOREIGN, 'Batch does not match the ticket'),
      );
    }

    const match = await this.matches.requireMatch(claims.match_id);
    const me = this.matches.requireParticipant(match, claims);
    const now = this.clock.now();
    this.assertOpenForTelemetry(match, now);

    if (!verifyBatchSignature(batch, this.matches.telemetryKey(me.ticketId))) {
      await this.flag(match, claims, IngestFlag.BAD_SIGNATURE, batch.seq);
      throw new UnauthorizedException(
        body(401, TELEMETRY_ERRORS.BAD_SIGNATURE, 'Batch signature is invalid'),
      );
    }

    const hash = batchHash(batch);
    const ack = (duplicate: boolean, nextSeq: number): TelemetryAck => ({
      accepted: true,
      duplicate,
      next_seq: nextSeq,
      server_time: now.getTime(),
    });

    const last = await this.repo.findLast(match._id, batch.slot);
    const nextSeq = last ? last.seq + 1 : 0;
    if (batch.seq < nextSeq) {
      return this.replay(match, claims, batch, hash, nextSeq, ack);
    }
    if (batch.seq > nextSeq) {
      throw new ConflictException(
        body(409, TELEMETRY_ERRORS.SEQ_GAP, 'Missing earlier batches', {
          next_seq: nextSeq,
        }),
      );
    }

    if (batch.prev_hash !== (last ? last.hash : null)) {
      await this.flag(match, claims, IngestFlag.CHAIN_BROKEN, batch.seq);
      throw new ConflictException(
        body(
          409,
          TELEMETRY_ERRORS.CHAIN_BROKEN,
          'prev_hash does not match the previous batch',
        ),
      );
    }

    const p = this.matches
      .participants(match)
      .find((x) => x.ticketId === me.ticketId)!;
    const expectedTick = last ? last.tickStart + last.tickCount : p.joinTick;
    if (batch.tick_start !== expectedTick) {
      // A gap is allowed only across a rejoin that lies inside it (by tick,
      // BF22): batches recorded before the drop may still be in flight and
      // land after the rejoin call, so the time they arrive says nothing.
      const rejoined = p.rejoins.some(
        (r) => r.tick >= expectedTick && r.tick <= batch.tick_start,
      );
      if (!(batch.tick_start > expectedTick && rejoined)) {
        await this.flag(
          match,
          claims,
          IngestFlag.TICK_DISCONTINUITY,
          batch.seq,
        );
        throw new ConflictException(
          body(
            409,
            TELEMETRY_ERRORS.TICK_DISCONTINUITY,
            'Ticks must continue the previous batch',
            {
              next_tick: expectedTick,
            },
          ),
        );
      }
    }

    const endTick = batch.tick_start + batch.tick_count;
    if (match.durationS !== null && endTick > match.durationS * TICK_HZ) {
      await this.flag(match, claims, IngestFlag.TICKS_OUT_OF_RANGE, batch.seq);
      throw new UnprocessableEntityException(
        body(
          422,
          TELEMETRY_ERRORS.TICKS_OUT_OF_RANGE,
          'Ticks beyond the match length',
        ),
      );
    }
    if (endTick > maxTickAt(match, now)) {
      await this.flag(match, claims, IngestFlag.TIME_DILATION, batch.seq);
      throw new UnprocessableEntityException(
        body(
          422,
          TELEMETRY_ERRORS.TICKS_FROM_FUTURE,
          'Ticks are ahead of server time',
        ),
      );
    }

    const inserted = await this.repo.insert({
      matchId: match._id,
      slot: batch.slot,
      seq: batch.seq,
      ticketId: me.ticketId,
      userId: new Types.ObjectId(claims.user_id),
      tickStart: batch.tick_start,
      tickCount: batch.tick_count,
      prevHash: batch.prev_hash,
      hash,
      samples: batch.samples,
      events: batch.events ?? [],
      observed: batch.observed ?? [],
      hud: batch.hud ?? null,
      sig: batch.sig,
      receivedAt: now,
      expireAt: new Date(now.getTime() + TELEMETRY_TTL_MS),
    });
    if (!inserted) {
      // A parallel retry stored this seq first.
      return this.replay(match, claims, batch, hash, batch.seq + 1, ack);
    }
    await this.matches.touchParticipant(match, me.ticketId, now);
    return ack(false, batch.seq + 1);
  }

  /**
   * BF22: the chain head of the caller's slot. Read only: it neither marks
   * the Captain as seen nor rejoins (that is `POST /matches/:id/rejoin`).
   */
  async head(claims: TicketClaims): Promise<TelemetryHead> {
    const match = await this.matches.requireMatch(claims.match_id);
    const me = this.matches.requireParticipant(match, claims);
    const p = this.matches
      .participants(match)
      .find((x) => x.ticketId === me.ticketId)!;
    const last = await this.repo.findLast(match._id, claims.slot);
    return {
      next_seq: last ? last.seq + 1 : 0,
      prev_hash: last ? last.hash : null,
      next_tick: last ? last.tickStart + last.tickCount : p.joinTick,
      points_total: last?.hud?.points_total ?? 0,
      server_time: this.clock.now().getTime(),
    };
  }

  /** Accepted batches of one slot in seq order (for validation and scoring). */
  loadBatches(
    matchId: Types.ObjectId,
    slot: number,
    range?: { from: number; to: number },
  ): Promise<MatchTelemetryRow[]> {
    return this.repo.findForSlot(matchId, slot, range);
  }

  /** One slot's samples as a contiguous timeline (gaps = INACTIVE), clipped to [from, to). */
  async loadSamples(
    matchId: Types.ObjectId,
    slot: number,
    range?: { from: number; to: number },
  ): Promise<Timeline> {
    const rows = await this.repo.findForSlot(matchId, slot, range);
    const timeline = assembleTimeline(
      rows.map((r) => ({
        tick_start: r.tickStart,
        tick_count: r.tickCount,
        samples: r.samples,
      })),
    );
    return range ? clipTimeline(timeline, range) : timeline;
  }

  /** Held match: keep the evidence past the TTL. */
  retain(matchId: Types.ObjectId): Promise<void> {
    return this.repo.retain(matchId);
  }

  private async replay(
    match: MatchRow,
    claims: TicketClaims,
    batch: TelemetryBatch,
    hash: string,
    nextSeq: number,
    ack: (duplicate: boolean, nextSeq: number) => TelemetryAck,
  ): Promise<TelemetryAck> {
    const stored = await this.repo.findBySeq(match._id, batch.slot, batch.seq);
    if (stored?.hash === hash) return ack(true, nextSeq);
    await this.flag(match, claims, IngestFlag.SEQ_CONFLICT, batch.seq);
    throw new ConflictException(
      body(
        409,
        TELEMETRY_ERRORS.SEQ_CONFLICT,
        'A different batch was already accepted for this seq',
        {
          next_seq: nextSeq,
        },
      ),
    );
  }

  private assertOpenForTelemetry(match: MatchRow, now: Date): void {
    if (match.status === MatchStatus.OPEN) {
      throw new ConflictException(
        body(409, TELEMETRY_ERRORS.NOT_STARTED, 'Match has not started'),
      );
    }
    const closed =
      match.status === MatchStatus.CANCELLED ||
      !match.startedAt ||
      (match.deadlineAt !== null && now >= match.deadlineAt);
    if (closed) {
      throw new GoneException(
        body(410, TELEMETRY_ERRORS.CLOSED, 'Match no longer accepts telemetry'),
      );
    }
  }

  private async throttle(userId: string): Promise<void> {
    let allowed = true;
    try {
      const second = Math.floor(this.clock.now().getTime() / 1000);
      allowed = await this.redis.checkRateLimit(
        `telemetry:rl:${userId}:${second}`,
        TELEMETRY_RATE_PER_S,
        2,
      );
    } catch (err) {
      // Fail open: the limiter protects the server, not the score.
      this.logger.warn(`Telemetry throttle unavailable: ${String(err)}`);
    }
    if (!allowed) {
      throw new HttpException(
        body(429, TELEMETRY_ERRORS.RATE_LIMITED, 'Too many telemetry batches'),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private flag(
    match: MatchRow,
    claims: TicketClaims,
    reason: IngestFlag,
    seq: number,
  ): Promise<void> {
    this.logger.warn(
      `TELEMETRY_FLAG ${reason} match=${claims.match_id} slot=${claims.slot} seq=${seq}`,
    );
    return this.matches.flagParticipant(match, claims.ticket_id, reason, seq);
  }
}

/** Last tick a batch may end at: elapsed server time × 20 + slack (§2.5). */
export function maxTickAt(match: MatchRow, now: Date): number {
  const elapsed = now.getTime() - (match.startedAt?.getTime() ?? now.getTime());
  return Math.floor(elapsed / TICK_MS) + TIME_DILATION_SLACK_TICKS;
}

/** Keeps ticks in [from, to) of a timeline. */
export function clipTimeline(
  timeline: Timeline,
  range: { from: number; to: number },
): Timeline {
  const start = Math.max(range.from, timeline.tick_start);
  const lo = start - timeline.tick_start;
  const n = Math.max(0, range.to - start);
  const samples = {} as Samples;
  for (const key of SAMPLE_KEYS) {
    samples[key] = timeline.samples[key].slice(lo, lo + n);
  }
  return { tick_start: start, samples };
}
