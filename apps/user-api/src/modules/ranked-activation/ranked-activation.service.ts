import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import type { LobbyConfig } from '@/modules/config/keys/lobby.schema';
import {
  ConfigEntry,
  type ConfigEntryDocument,
} from '@/modules/config/schemas/config-entry.schema';
import { MailerService } from '@/modules/mailer/mailer.service';
import { riyadhTime } from '@/modules/mailer/mail-templates';
import {
  Match,
  type MatchDocument,
} from '@/modules/match/schemas/match.schema';
import { MatchStatus } from '@/modules/match/types/match.types';
import { ReportReason } from '@/modules/player-report/schemas/player-report.schema';
import { UserRole } from '@/modules/user/schemas/user.schema';
import {
  evaluateRankedBar,
  RANKED_BAR,
  RANKED_MODE_NAMES,
  RANKED_MODES,
  type RankedBarSnapshot,
  type RankedMode,
  type RankedModeStats,
} from './ranked-activation.logic';
import {
  RankedActivationEvent,
  RankedActivationEventKind,
  type RankedActivationEventDocument,
} from './schemas/ranked-activation-event.schema';

/** A match that ran to its end (settlement may still be running). */
const COMPLETED: readonly MatchStatus[] = [
  MatchStatus.ENDED,
  MatchStatus.SCORING,
  MatchStatus.SETTLED,
];

export interface RankedActor {
  actorId: string | null;
  role: UserRole;
  reason: string;
}

/** ADM-04 row per mode. */
export interface RankedModeView {
  mode: RankedMode;
  name: string;
  live: boolean;
  ranked_enabled: boolean;
  bar: RankedBarSnapshot;
  alert: { sent_at: string; mail_result: string | null } | null;
  last_approval: {
    approved_by: string | null;
    approver_role: string | null;
    approved_at: string;
    reason: string | null;
    lobby_version: number | null;
    snapshot: Record<string, unknown>;
  } | null;
}

/**
 * BF34b NEW-2 (Game Modes Structure #23–#25; Ashish 2026-11-30 #1):
 * - `overview()`: the data bar per mode, the alert state and the last
 *   approval record (read-only);
 * - `activate()`: Bilkesh (LEAD) switches ranked on through Lobby Config
 *   once the bar is met; the approval record keeps approver, time and the
 *   metric snapshot, and the audit log gets the same;
 * - `alertWhenMet()`: once per mode, when the bar is met and ranked is off,
 *   an admin notice (the ADM-04 `alert`) and an email to the LEAD (NEW-5).
 */
@Injectable()
export class RankedActivationService {
  private readonly logger = new Logger(RankedActivationService.name);

  constructor(
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    @InjectModel(Match.name) private readonly matches: Model<MatchDocument>,
    @InjectModel(ConfigEntry.name)
    private readonly entries: Model<ConfigEntryDocument>,
    @InjectModel(RankedActivationEvent.name)
    private readonly events: Model<RankedActivationEventDocument>,
    private readonly audit: AdminAuditService,
    @Optional() private readonly mailer?: MailerService,
  ) {}

  async overview(): Promise<{
    bar: typeof RANKED_BAR;
    approver_role: 'LEAD';
    modes: RankedModeView[];
  }> {
    const now = this.clock.now();
    const lobby = await this.config.get('lobby');
    const modes = await Promise.all(
      RANKED_MODES.map((mode) => this.modeView(mode, lobby, now)),
    );
    return { bar: RANKED_BAR, approver_role: 'LEAD', modes };
  }

  /** The bar for one mode at `now` (no writes). */
  async snapshot(mode: RankedMode, now = this.clock.now()) {
    return evaluateRankedBar(mode, await this.stats(mode), now);
  }

  /**
   * LEAD switches ranked on for a mode (BF61, Lobby Config #11: a LEAD
   * approval, ADMIN no longer); refused until the bar is met.
   */
  async activate(
    mode: RankedMode,
    actor: RankedActor,
  ): Promise<RankedModeView> {
    if (actor.role !== UserRole.LEAD) {
      throw new ForbiddenException({
        code: 'RANKED_NOT_APPROVER',
        message: 'Only Bilkesh (Live Ops manager, LEAD) activates ranked',
      });
    }
    const now = this.clock.now();
    const lobby = await this.config.get('lobby');
    if (lobby.modes[mode].ranked_enabled) {
      throw new BadRequestException({
        code: 'RANKED_ALREADY_ON',
        message: `${RANKED_MODE_NAMES[mode]} is already ranked.`,
      });
    }
    const bar = await this.snapshot(mode, now);
    if (!bar.met) {
      throw new BadRequestException({
        code: 'RANKED_BAR_NOT_MET',
        message: `The ranked-activation data bar is not met for ${RANKED_MODE_NAMES[mode]}.`,
        bar,
      });
    }

    // First change of the call: it goes on this request's audit row.
    await this.audit.record(
      {
        target: `ranked_activation:${mode}`,
        before: { ranked_enabled: false },
        after: { ranked_enabled: true, snapshot: bar },
        reason: actor.reason,
      },
      { actorId: actor.actorId },
    );

    const next: LobbyConfig = structuredClone(lobby);
    next.modes[mode].ranked_enabled = true;
    const configActor = { actorId: actor.actorId, reason: actor.reason };
    const draft = await this.config.createDraft('lobby', next, configActor);
    await this.config.approve('lobby', draft.version, configActor);
    await this.config.activate('lobby', draft.version, configActor);

    await this.events.create({
      mode,
      kind: RankedActivationEventKind.APPROVAL,
      at: now,
      actorId:
        actor.actorId && Types.ObjectId.isValid(actor.actorId)
          ? new Types.ObjectId(actor.actorId)
          : null,
      actorRole: UserRole[actor.role] ?? null,
      reason: actor.reason,
      lobbyVersion: draft.version,
      snapshot: bar as unknown as Record<string, unknown>,
    });
    return this.modeView(mode, next, now);
  }

  /** Sends the one-time alert for every mode whose bar is met while ranked is off. */
  async alertWhenMet(): Promise<RankedMode[]> {
    const now = this.clock.now();
    const lobby = await this.config.get('lobby');
    const sent: RankedMode[] = [];
    for (const mode of RANKED_MODES) {
      if (lobby.modes[mode].ranked_enabled) continue;
      if (
        await this.events.exists({
          mode,
          kind: RankedActivationEventKind.ALERT,
        })
      )
        continue;
      const bar = await this.snapshot(mode, now);
      if (!bar.met) continue;
      try {
        await this.events.create({
          mode,
          kind: RankedActivationEventKind.ALERT,
          at: now,
          snapshot: bar as unknown as Record<string, unknown>,
        });
      } catch (error) {
        // Another instance sent it (one_alert_per_mode).
        if ((error as { code?: number }).code === 11000) continue;
        throw error;
      }
      const mail = await this.mailer?.send({
        template: 'ranked_activation_ready',
        role: 'lead',
        ref: `ranked_activation:${mode}`,
        at: now,
        vars: {
          mode_name: RANKED_MODE_NAMES[mode],
          weeks_live: bar.weeks_live,
          matches: bar.matches,
          exploit_pct: bar.exploit_pct,
          variation_pct: bar.variation_pct,
          measured_at: riyadhTime(now),
        },
      });
      await this.events.updateOne(
        { mode, kind: RankedActivationEventKind.ALERT },
        { $set: { mailResult: mail?.result ?? null } },
      );
      this.logger.log(
        `Ranked activation bar met: ${mode} (mail ${mail?.result ?? 'none'})`,
      );
      sent.push(mode);
    }
    return sent;
  }

  private async modeView(
    mode: RankedMode,
    lobby: LobbyConfig,
    now: Date,
  ): Promise<RankedModeView> {
    const m = lobby.modes[mode];
    const [bar, alert, approval] = await Promise.all([
      this.snapshot(mode, now),
      this.events
        .findOne({ mode, kind: RankedActivationEventKind.ALERT })
        .lean<RankedActivationEvent>(),
      this.events
        .findOne({ mode, kind: RankedActivationEventKind.APPROVAL })
        .sort({ at: -1 })
        .lean<RankedActivationEvent>(),
    ]);
    return {
      mode,
      name: RANKED_MODE_NAMES[mode],
      live: m.auto_enabled || m.custom_enabled,
      ranked_enabled: m.ranked_enabled,
      bar,
      alert: alert
        ? {
            sent_at: alert.at.toISOString(),
            mail_result: alert.mailResult ?? null,
          }
        : null,
      last_approval: approval
        ? {
            approved_by: approval.actorId ? String(approval.actorId) : null,
            approver_role: approval.actorRole ?? null,
            approved_at: approval.at.toISOString(),
            reason: approval.reason ?? null,
            lobby_version: approval.lobbyVersion ?? null,
            snapshot: approval.snapshot,
          }
        : null,
    };
  }

  /** Go-live and the match numbers of a mode since then. */
  private async stats(mode: RankedMode): Promise<RankedModeStats> {
    const goLiveAt = await this.goLiveAt(mode);
    if (!goLiveAt) {
      return {
        goLiveAt: null,
        matches: 0,
        exploitMatches: 0,
        meanS: null,
        stdevS: null,
      };
    }
    const [row] = await this.matches.aggregate<{
      matches: number;
      exploit: number;
      mean: number | null;
      stdev: number | null;
    }>([
      {
        $match: {
          mode,
          status: { $in: COMPLETED },
          startedAt: { $gte: goLiveAt },
          endedAt: { $ne: null },
        },
      },
      {
        $project: {
          durS: { $divide: [{ $subtract: ['$endedAt', '$startedAt'] }, 1000] },
          users: '$participants.userId',
        },
      },
      // An anti-cheat hold on the match (any flag; each match once).
      {
        $lookup: {
          from: 'anti_cheat_flags',
          localField: '_id',
          foreignField: 'matchId',
          pipeline: [{ $limit: 1 }, { $project: { _id: 1 } }],
          as: 'flag',
        },
      },
      // A Cheating report about this match, by and about Captains who played it.
      {
        $lookup: {
          from: 'player_reports',
          let: { mid: '$_id', users: '$users' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$matchId', '$$mid'] },
                    { $eq: ['$reason', ReportReason.CHEATING] },
                    { $in: ['$reporterId', '$$users'] },
                    { $in: ['$reportedId', '$$users'] },
                  ],
                },
              },
            },
            { $limit: 1 },
            { $project: { _id: 1 } },
          ],
          as: 'report',
        },
      },
      {
        $group: {
          _id: null,
          matches: { $sum: 1 },
          exploit: {
            $sum: {
              $cond: [
                {
                  $or: [
                    { $gt: [{ $size: '$flag' }, 0] },
                    { $gt: [{ $size: '$report' }, 0] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          mean: { $avg: '$durS' },
          stdev: { $stdDevPop: '$durS' },
        },
      },
    ]);
    return {
      goLiveAt,
      matches: row?.matches ?? 0,
      exploitMatches: row?.exploit ?? 0,
      meanS: row?.mean ?? null,
      stdevS: row?.stdev ?? null,
    };
  }

  /** The first activation of a Lobby Config with the mode on (auto or custom rooms). */
  private async goLiveAt(mode: RankedMode): Promise<Date | null> {
    const row = await this.entries
      .findOne(
        {
          key: 'lobby',
          activatedAt: { $ne: null },
          $or: [
            { [`payload.modes.${mode}.auto_enabled`]: true },
            { [`payload.modes.${mode}.custom_enabled`]: true },
          ],
        },
        { activatedAt: 1 },
      )
      .sort({ activatedAt: 1 })
      .lean<{ activatedAt: Date | null }>();
    return row?.activatedAt ?? null;
  }
}
