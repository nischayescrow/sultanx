import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { ClockService } from '../clock/clock.service';
import { RemoteConfigService } from '../config/config.service';
import { ModeGateService } from '../config/mode-gate.service';
import { indexAt } from '../config/prosperity.service';
import { maintenanceStateAt } from '../config/app-status';
import {
  ReportCase,
  ReportCaseStatus,
} from '../player-report/schemas/player-report.schema';
import {
  AntiCheatFlag,
  AntiCheatFlagStatus,
} from '../anti-cheat/schemas/anti-cheat-flag.schema';
import { SupportTicket } from '../support/schemas/support-ticket.schema';
import { TicketSource, TicketStatus } from '../support/types/support.types';
import {
  CampaignStatus,
  NotifCampaign,
} from '../notif/schemas/notif-campaign.schema';
import { StoreRetroAdminService } from '../store/front/store-retro-admin.service';

const DAY_MS = 24 * 60 * 60 * 1000;

/** ADM-02 queue keys, in board order. */
export const OVERVIEW_QUEUES = [
  'reports',
  'anti_cheat',
  'appeals',
  'tickets',
  'campaigns',
  'experiments',
  'rest',
  'coverage',
] as const;
export type OverviewQueueKey = (typeof OVERVIEW_QUEUES)[number];

export interface OverviewQueue {
  key: OverviewQueueKey;
  open: number;
  /** Oldest open item (ISO); null when nothing is open or no time is kept. */
  oldest_at: string | null;
}

/**
 * ADM-02 Overview · Live status (M26): what players get right now and what
 * is waiting for a staff decision. Counts and switches only, no player data.
 */
@Injectable()
export class AdminOverviewService {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly modes: ModeGateService,
    private readonly clock: ClockService,
    private readonly retro: StoreRetroAdminService,
    @InjectModel(ReportCase.name)
    private readonly cases: Model<ReportCase>,
    @InjectModel(AntiCheatFlag.name)
    private readonly flags: Model<AntiCheatFlag>,
    @InjectModel(SupportTicket.name)
    private readonly tickets: Model<SupportTicket>,
    @InjectModel(NotifCampaign.name)
    private readonly campaigns: Model<NotifCampaign>,
  ) {}

  async overview() {
    const now = this.clock.now();
    const [kpis, queues] = await Promise.all([
      this.kpis(now),
      this.queues(now),
    ]);
    return { data: { now: now.toISOString(), kpis, queues } };
  }

  private async kpis(now: Date) {
    const [modes, maintenance, versions, prosperity, notif, ab] =
      await Promise.all([
        this.modes.all(),
        this.config.get('maintenance'),
        this.config.get('version_policy'),
        this.config.get('prosperity'),
        this.config.get('notif'),
        this.config.get('ab'),
      ]);
    const live = modes.filter((m) => m.state === 'available');
    const m = maintenanceStateAt(maintenance, now);
    const exps = ab.experiments;
    return {
      modes: {
        live: live.length,
        total: modes.length,
        codes: live.map((x) => x.code),
      },
      maintenance: { phase: m.phase, kind: m.kind, start_at: m.start_at },
      versions: { msv: versions.msv, recommended: versions.recommended },
      prosperity: { index: indexAt(prosperity.changes, now) },
      push: { global_enabled: notif.global_enabled },
      experiments: {
        running: exps.filter((e) => e.state === 'running').length,
        paused: exps.filter((e) => e.state === 'paused').length,
      },
    };
  }

  private async queues(now: Date): Promise<OverviewQueue[]> {
    const notResolved = { $ne: TicketStatus.RESOLVED };
    const [reports, flags, appeals, tickets, campaigns, ab, retro] =
      await Promise.all([
        this.countOldest(
          this.cases,
          { status: ReportCaseStatus.OPEN },
          'firstReportedAt',
        ),
        this.countOldest(
          this.flags,
          { status: AntiCheatFlagStatus.OPEN },
          'createdAt',
        ),
        this.countOldest(
          this.tickets,
          { source: TicketSource.APPEAL, status: notResolved },
          'createdAt',
        ),
        this.countOldest(
          this.tickets,
          { source: { $ne: TicketSource.APPEAL }, status: notResolved },
          'createdAt',
        ),
        // No submit time is kept; the last edit is the submit (in_review
        // campaigns cannot be edited).
        this.countOldest(
          this.campaigns,
          { status: CampaignStatus.IN_REVIEW },
          'updatedAt',
        ),
        this.config.get('ab'),
        this.retro.retro(),
      ]);
    const alarm = retro.data.coverageAlarm;
    return [
      { key: 'reports', ...reports },
      { key: 'anti_cheat', ...flags },
      { key: 'appeals', ...appeals },
      { key: 'tickets', ...tickets },
      { key: 'campaigns', ...campaigns },
      {
        key: 'experiments',
        open: ab.experiments.filter((e) => e.state === 'review').length,
        oldest_at: null,
      },
      { key: 'rest', open: retro.data.restCandidates.length, oldest_at: null },
      {
        key: 'coverage',
        open: alarm.length,
        oldest_at: alarm.length
          ? new Date(now.getTime() - alarm[0].days * DAY_MS).toISOString()
          : null,
      },
    ];
  }

  private async countOldest<T>(
    model: Model<T>,
    filter: Record<string, unknown>,
    field: string,
  ): Promise<{ open: number; oldest_at: string | null }> {
    const [open, first] = await Promise.all([
      model.countDocuments(filter),
      model
        .findOne(filter, { [field]: 1 })
        .sort({ [field]: 1 })
        .lean<Record<string, unknown>>(),
    ]);
    const at = first?.[field];
    return {
      open,
      oldest_at: at instanceof Date ? at.toISOString() : null,
    };
  }
}
