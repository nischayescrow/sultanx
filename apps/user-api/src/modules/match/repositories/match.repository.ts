import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { Match, MatchDocument } from '../schemas/match.schema';
import { MatchStatus, ParticipantExit } from '../types/match.types';
import type {
  MatchCutRecord,
  MatchMode,
  ParticipantSettlement,
} from '../types/match.types';

export type MatchRow = MongoEntity<Match>;

/** Update operators the match service uses; `rev` is bumped by the repository. */
export interface MatchUpdate {
  $set?: Record<string, unknown>;
  $unset?: Record<string, unknown>;
  $push?: Record<string, unknown>;
  $pull?: Record<string, unknown>;
  $inc?: Record<string, number>;
}

@Injectable()
export class MatchRepository {
  constructor(
    @InjectModel(Match.name)
    private readonly model: Model<MatchDocument>,
  ) {}

  findById(id: string): Promise<MatchRow | null> {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return this.model.findById(id).lean<MatchRow>();
  }

  /**
   * Ranked Auto matches the player started (bot-filled, quit or disconnect
   * included), counted up to `limit` (new-player pool, Room R3).
   */
  countStartedRanked(userId: string, limit: number): Promise<number> {
    return this.model
      .countDocuments(
        {
          'participants.userId': new Types.ObjectId(userId),
          ranked: true,
          roomKind: 'auto',
          startedAt: { $ne: null },
        },
        { limit },
      )
      .exec();
  }

  findByFusionKey(fusionKey: string): Promise<MatchRow | null> {
    return this.model.findOne({ fusionKey }).lean<MatchRow>();
  }

  /**
   * Drift Club records of one Fusion room that overlap [from, to): live ones
   * and ones that ended inside the range, oldest first (G04).
   */
  findClubRoom(
    fusionSession: string,
    from: Date,
    to: Date,
  ): Promise<MatchRow[]> {
    return this.model
      .find({
        fusionSession,
        mode: GameModeCode.DRIFT_CLUB,
        startedAt: { $ne: null, $lt: to },
        $or: [{ endedAt: null }, { endedAt: { $gte: from } }],
      })
      .sort({ startedAt: 1 })
      .lean<MatchRow[]>();
  }

  /** The oldest live Drift Club record of a Fusion room (its room clock), or null. */
  findLiveClubRoom(fusionSession: string): Promise<MatchRow | null> {
    return this.model
      .findOne({
        fusionSession,
        mode: GameModeCode.DRIFT_CLUB,
        status: MatchStatus.LIVE,
        club: { $ne: null },
      })
      .sort({ startedAt: 1 })
      .lean<MatchRow>();
  }

  /** The match holding this player's ticket request (idempotent retry). */
  findByRequest(userId: string, requestId: string): Promise<MatchRow | null> {
    return this.model
      .findOne({
        participants: {
          $elemMatch: { userId: new Types.ObjectId(userId), requestId },
        },
      })
      .lean<MatchRow>();
  }

  /** Inserts a match; null when another request took the same Fusion session. */
  async insert(
    doc: Omit<Match, 'rev'> & { _id: Types.ObjectId },
  ): Promise<MatchRow | null> {
    try {
      const [created] = await this.model.create([{ ...doc, rev: 0 }]);
      return created.toObject();
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) return null;
      throw err;
    }
  }

  /**
   * Compare-and-set on `rev`: applies `update` only if nobody wrote since
   * `rev` was read. Returns the new document, or null on a lost race.
   */
  casUpdate(
    id: Types.ObjectId,
    rev: number,
    update: MatchUpdate,
    arrayFilters?: Record<string, unknown>[],
  ): Promise<MatchRow | null> {
    const { $inc, ...rest } = update;
    return this.model
      .findOneAndUpdate(
        { _id: id, rev },
        { ...rest, $inc: { ...$inc, rev: 1 } },
        {
          returnDocument: 'after',
          ...(arrayFilters ? { arrayFilters } : {}),
        },
      )
      .lean<MatchRow>();
  }

  /** Activity mark that needs no CAS (telemetry ack, rejoin check). */
  async touchParticipant(
    id: Types.ObjectId,
    ticketId: string,
    at: Date,
  ): Promise<void> {
    await this.model.updateOne(
      { _id: id, 'participants.ticketId': ticketId },
      { $max: { 'participants.$.lastSeenAt': at } },
    );
  }

  async pushRejoin(
    id: Types.ObjectId,
    ticketId: string,
    rejoin: { at: Date; tick: number },
  ): Promise<void> {
    await this.model.updateOne(
      { _id: id, 'participants.ticketId': ticketId },
      {
        $push: { 'participants.$.rejoins': rejoin },
        $max: { 'participants.$.lastSeenAt': rejoin.at },
      },
    );
  }

  /** Sets a server-decided exit unless the participant already has one. */
  async setExitIfActive(
    id: Types.ObjectId,
    ticketId: string,
    exit: ParticipantExit,
    at: Date,
  ): Promise<void> {
    await this.model.updateOne(
      { _id: id },
      {
        $set: {
          'participants.$[p].exit': exit,
          'participants.$[p].exitAt': at,
        },
      },
      { arrayFilters: [{ 'p.ticketId': ticketId, 'p.exit': null }] },
    );
  }

  /** Appends an ingest flag (kept to the last 50 per participant). */
  async pushIngestFlag(
    id: Types.ObjectId,
    ticketId: string,
    flag: { reason: string; seq: number | null; at: Date },
  ): Promise<void> {
    await this.model.updateOne(
      { _id: id, 'participants.ticketId': ticketId },
      {
        $push: {
          'participants.$.ingestFlags': { $each: [flag], $slice: -50 },
        },
      },
    );
  }

  async setValidation(
    id: Types.ObjectId,
    ticketId: string,
    validation: Match['participants'][number]['validation'],
  ): Promise<void> {
    await this.model.updateOne(
      { _id: id, 'participants.ticketId': ticketId },
      { $set: { 'participants.$.validation': validation } },
    );
  }

  /** Drift points of a player's last validated matches in a mode, newest first. */
  async recentValidatedPoints(
    userId: string,
    mode: MatchMode,
    excludeMatchId: Types.ObjectId,
    limit: number,
  ): Promise<number[]> {
    const uid = new Types.ObjectId(userId);
    const rows = await this.model
      .find(
        {
          _id: { $ne: excludeMatchId },
          mode,
          participants: {
            $elemMatch: { userId: uid, validation: { $type: 'object' } },
          },
        },
        { participants: 1, endedAt: 1 },
      )
      .sort({ endedAt: -1 })
      .limit(limit)
      .lean<MatchRow[]>();
    return rows.flatMap((row) =>
      row.participants
        .filter((p) => p.userId.equals(uid) && p.validation)
        .slice(0, 1)
        .map((p) => p.validation!.drift_points),
    );
  }

  /** Matches started on `dayKey` where both players took part. */
  countSharedOnDay(
    userA: string,
    userB: string,
    dayKey: string,
  ): Promise<number> {
    return this.model.countDocuments({
      dayKey,
      status: { $ne: MatchStatus.CANCELLED },
      'participants.userId': {
        $all: [new Types.ObjectId(userA), new Types.ObjectId(userB)],
      },
    });
  }

  // ── Settlement (T22) ──────────────────────────────────────────────────

  /**
   * Claims one participant for settlement: a fresh claim, or a `settling`
   * claim older than `staleBefore` (crashed worker). Steps already done stay.
   */
  async claimSettlement(
    id: Types.ObjectId,
    ticketId: string,
    now: Date,
    staleBefore: Date,
  ): Promise<boolean> {
    const fresh = await this.model.updateOne(
      {
        _id: id,
        participants: { $elemMatch: { ticketId, settlement: null } },
      },
      {
        $set: {
          'participants.$.settlement': {
            state: 'settling',
            claimedAt: now,
            settledAt: null,
            steps: [],
          },
        },
        $inc: { rev: 1 },
      },
    );
    if (fresh.modifiedCount === 1) return true;
    const stale = await this.model.updateOne(
      {
        _id: id,
        participants: {
          $elemMatch: {
            ticketId,
            'settlement.state': 'settling',
            'settlement.claimedAt': { $lt: staleBefore },
          },
        },
      },
      {
        $set: { 'participants.$.settlement.claimedAt': now },
        $inc: { rev: 1 },
      },
    );
    return stale.modifiedCount === 1;
  }

  /**
   * A failed settle attempt gives back the participant claim it took at
   * `claimedAt`: dated at the epoch, so the next attempt's stale branch of
   * `claimSettlement` takes it at once. Steps already done stay marked.
   */
  async releaseSettlementClaim(
    id: Types.ObjectId,
    ticketId: string,
    claimedAt: Date,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      {
        _id: id,
        participants: {
          $elemMatch: {
            ticketId,
            'settlement.state': 'settling',
            'settlement.claimedAt': claimedAt,
          },
        },
      },
      {
        $set: { 'participants.$.settlement.claimedAt': new Date(0) },
        $inc: { rev: 1 },
      },
    );
    return res.modifiedCount === 1;
  }

  /**
   * A failed settle attempt hands its match back: `scoring` → `ended`. The
   * recovery sweep leaves it alone until `retryAt` (the job's own retries do
   * not wait).
   */
  async releaseScoringClaim(
    id: Types.ObjectId,
    scoringAt: Date,
    retryAt: Date | null = null,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      { _id: id, status: MatchStatus.SCORING, scoringAt },
      {
        $set: { status: MatchStatus.ENDED, settleRetryAt: retryAt },
        $inc: { rev: 1 },
      },
    );
    return res.modifiedCount === 1;
  }

  /** Marks a fan-out step done; false when it already was (at most once). */
  async claimSettlementStep(
    id: Types.ObjectId,
    ticketId: string,
    step: string,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      {
        _id: id,
        participants: {
          $elemMatch: { ticketId, 'settlement.steps': { $ne: step } },
        },
      },
      {
        $addToSet: { 'participants.$.settlement.steps': step },
        $inc: { rev: 1 },
      },
    );
    return res.modifiedCount === 1;
  }

  /** Writes settlement fields (state, result …) without touching `steps`. */
  async setSettlementFields(
    id: Types.ObjectId,
    ticketId: string,
    fields: Partial<Omit<ParticipantSettlement, 'steps'>>,
  ): Promise<void> {
    const $set: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      $set[`participants.$.settlement.${k}`] = v;
    }
    await this.model.updateOne(
      { _id: id, 'participants.ticketId': ticketId },
      { $set, $inc: { rev: 1 } },
    );
  }

  /** Stores a live Elimination cut once per window (first decision wins). */
  async pushCut(
    id: Types.ObjectId,
    cut: MatchCutRecord,
  ): Promise<MatchRow | null> {
    return this.model
      .findOneAndUpdate(
        { _id: id, 'cuts.window': { $ne: cut.window } },
        { $push: { cuts: cut }, $inc: { rev: 1 } },
        { returnDocument: 'after' },
      )
      .lean<MatchRow>();
  }

  /**
   * Ended matches waiting for settlement (past their `settleRetryAt`), or
   * stuck in `scoring` since before `staleBefore`; never one with
   * `maxAttempts` settle attempts already (it waits for a person).
   */
  findUnsettled(
    staleBefore: Date,
    now: Date,
    maxAttempts: number,
    limit: number,
  ): Promise<MatchRow[]> {
    return this.model
      .find(
        {
          $or: [
            {
              status: MatchStatus.ENDED,
              settleRetryAt: { $not: { $gt: now } },
            },
            { status: MatchStatus.SCORING, scoringAt: { $lt: staleBefore } },
          ],
          settleAttempts: { $not: { $gte: maxAttempts } },
        },
        { _id: 1 },
      )
      .sort({ endedAt: 1 })
      .limit(limit)
      .lean<MatchRow[]>();
  }

  /**
   * The player's latest settled match in a play session and mode, before
   * `before` (session win streak, MO-02 / RA F#7).
   */
  async lastSessionSettlement(
    userId: string,
    playSessionId: string,
    mode: MatchMode,
    excludeMatchId: Types.ObjectId,
    before: Date,
  ): Promise<ParticipantSettlement | null> {
    const uid = new Types.ObjectId(userId);
    const row = await this.model
      .findOne(
        {
          _id: { $ne: excludeMatchId },
          mode,
          endedAt: { $lte: before },
          participants: {
            $elemMatch: {
              userId: uid,
              playSessionId,
              'settlement.state': { $in: ['settled', 'held'] },
            },
          },
        },
        { participants: 1 },
      )
      .sort({ endedAt: -1 })
      .lean<MatchRow>();
    const p = row?.participants.find(
      (x) => x.userId.equals(uid) && x.settlement,
    );
    return p?.settlement ?? null;
  }

  /** BF69: the best single drift of the player's other paid Training sessions. */
  async bestTrainingDrift(
    userId: string,
    excludeMatchId: Types.ObjectId,
  ): Promise<{ points: number; matchId: Types.ObjectId } | null> {
    const uid = new Types.ObjectId(userId);
    const [row] = await this.model.aggregate<{
      matchId: Types.ObjectId;
      points: number;
    }>([
      {
        $match: {
          _id: { $ne: excludeMatchId },
          mode: 'training',
          'participants.userId': uid,
        },
      },
      { $unwind: '$participants' },
      {
        $match: {
          'participants.userId': uid,
          'participants.settlement.paid': true,
          'participants.settlement.state': { $ne: 'voided' },
        },
      },
      {
        $project: {
          _id: 0,
          matchId: '$_id',
          points: {
            $ifNull: [
              '$participants.settlement.result.stats.best_single_drift',
              0,
            ],
          },
        },
      },
      { $sort: { points: -1 } },
      { $limit: 1 },
    ]);
    return row && row.points > 0 ? row : null;
  }

  /** True when the player already got EB-01 for this mode on `dayKey`. */
  async firstOfDayUsed(
    userId: string,
    mode: MatchMode,
    dayKey: string,
    excludeMatchId: Types.ObjectId,
  ): Promise<boolean> {
    const found = await this.model.exists({
      _id: { $ne: excludeMatchId },
      mode,
      dayKey,
      participants: {
        $elemMatch: {
          userId: new Types.ObjectId(userId),
          'settlement.firstOfDay': true,
        },
      },
    });
    return found !== null;
  }
}
