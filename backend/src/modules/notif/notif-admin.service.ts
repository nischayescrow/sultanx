import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash, randomUUID } from 'crypto';
import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import type { NotifConfig } from '@/modules/config/keys/notif.schema';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { riyadhTime } from '@/modules/mailer/mail-templates';
import { MailerService } from '@/modules/mailer/mailer.service';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '@/modules/redis/redis.constant';
import { AuthType } from '@/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { UserAuthProviderService } from '@/modules/user-auth-provider/user-auth-provider.service';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { UserService } from '@/modules/user/user.service';
import { NOTIF_CATALOG, findNt, ntVariant } from './notif.catalog';
import { hasLintErrors, lintCopy, type LintIssue } from './notif-linter';
import {
  COLLISION_SLOT_HOURS,
  DEDUPE_HOURS,
  NOTIF_FALLBACK_TZ,
  RAMADAN_WINDOW,
  addDays,
  localClock,
} from './notif-policy';
import { NOTIF_SEGMENTS, findSegment } from './notif-segments';
import {
  CAMPAIGN_EXPERIMENTS,
  campaignExperimentError,
  controlVariantOf,
} from './notif-experiments';
import {
  NotifSchedulerService,
  firstTarget,
  nextDate,
} from './notif-scheduler.service';
import { NotifSendService, deeplinkOf } from './notif-send.service';
import { NotifQueueService } from './notif-queue.service';
import {
  assertUploadedImage,
  NOTIF_IMAGE_STORE,
  type NotifImageStore,
} from './media/notif-image-store';
import type { CampaignBody, TemplateBody } from './dto/notif-admin.schemas';
import { DeliveryEventRepository } from './repositories/delivery-event.repository';
import { DeviceTokenRepository } from './repositories/device-token.repository';
import { NotifProfileRepository } from './repositories/notif-profile.repository';
import {
  CampaignRepository,
  type CampaignRow,
  TemplateRepository,
  type TemplateRow,
  TestDeviceRepository,
} from './repositories/notif-admin.repositories';
import { NotifSourcesRepository } from './repositories/notif-sources.repository';
import { SendLogRepository } from './repositories/send-log.repository';
import { OptoutEventRepository } from './repositories/optout-event.repository';
import {
  WAREHOUSE_READER,
  type WarehouseReader,
} from '@/modules/warehouse/warehouse.types';
import {
  type CampaignCopy,
  CampaignChannel,
  type CampaignSchedule,
  CampaignStatus,
} from './schemas/notif-campaign.schema';
import {
  TemplateLocale,
  TemplateStatus,
} from './schemas/notif-template.schema';
import {
  NOTIF_CATEGORIES,
  NotifCategory,
  SendOutcome,
  SuppressReason,
} from './types/notif.types';

/** Two different approvers at this audience size (Data Model campaigns). */
export const TWO_PERSON_AUDIENCE = 100_000;
/** Test sends per staff member per hour (API sheet). */
export const TEST_SENDS_PER_HOUR = 20;
/** BF34b #14 (N-18): weeks in the category opt-out trend. */
const TREND_WEEKS = 4;
const MAX_TEST_DEVICES = 50;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const PAGE = 500;

export interface Actor {
  id: string;
  role: UserRole;
  reason?: string | null;
}

/**
 * Admin side of push (Notifications › API + Admin Panel, ADM-22…29): the
 * template library, campaigns (builder, review with password re-check and
 * the 2-person rule at 100k+, pause/resume/cancel, reschedule), test sends
 * to allow-listed devices, the segment library, the kill switch, the live
 * monitor, the scheduler calendar and scorecards. Writes are audited by
 * `@AdminOnly`; services attach old → new values with `audit.record`.
 */
@Injectable()
export class NotifAdminService {
  constructor(
    private readonly templates: TemplateRepository,
    private readonly campaigns: CampaignRepository,
    private readonly testDevices: TestDeviceRepository,
    private readonly sendLog: SendLogRepository,
    private readonly events: DeliveryEventRepository,
    private readonly profiles: NotifProfileRepository,
    private readonly tokens: DeviceTokenRepository,
    private readonly sources: NotifSourcesRepository,
    private readonly send: NotifSendService,
    private readonly scheduler: NotifSchedulerService,
    private readonly queue: NotifQueueService,
    private readonly config: RemoteConfigService,
    private readonly audit: AdminAuditService,
    private readonly clock: ClockService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly authProviders: UserAuthProviderService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    @Optional() private readonly mailer?: MailerService,
    // BF34b NEW-16: opt-out ticker and each campaign's share.
    @Optional() private readonly optouts?: OptoutEventRepository,
    // BF34b NEW-15: BigQuery-backed segment counts (fixture until A26).
    @Optional()
    @Inject(WAREHOUSE_READER)
    private readonly warehouse?: WarehouseReader,
    // §105 NEW-14 correction: push images come from an upload only.
    @Optional()
    @Inject(NOTIF_IMAGE_STORE)
    private readonly images?: NotifImageStore,
  ) {}

  // ── Catalog ──

  catalog() {
    return NOTIF_CATALOG.map((i) => ({
      id: i.id,
      name: i.name,
      category: i.category,
      channel: i.channel,
      push: i.push,
      inbox: i.inbox,
      priority: i.priority,
      deeplink: i.deeplink,
      trigger: i.trigger,
      source: i.source,
      variables: i.variables,
      expiring: i.expiring,
      cap_exempt: i.capExempt,
      daily: i.daily,
      variants: i.variants,
      /** Admin campaigns may target it (push types with GDD copy or a template). */
      campaignable: i.push || i.inbox,
    }));
  }

  // ── Templates (ADM-23a) ──

  async listTemplates(nt?: string) {
    const rows = await this.templates.list({ nt });
    return rows.map((r) => this.templateView(r));
  }

  async createTemplate(body: TemplateBody, actor: Actor) {
    const item = findNt(body.nt);
    if (!item) throw new NotFoundException({ code: 'NOTIF_UNKNOWN_NT' });
    const lint = lintCopy({
      nt: body.nt,
      title_en: body.locale === TemplateLocale.EN ? body.title : 'x',
      body_en: body.locale === TemplateLocale.EN ? body.body : 'x',
      cta_en: body.locale === TemplateLocale.EN ? body.cta : null,
      title_ar: body.locale === TemplateLocale.AR ? body.title : null,
      body_ar: body.locale === TemplateLocale.AR ? body.body : null,
    }).filter((i) => i.code !== 'parity' && i.code !== 'arabic_optional');
    if (hasLintErrors(lint)) {
      throw new BadRequestException({ code: 'NOTIF_LINT', issues: lint });
    }
    assertUploadedImage(body.image_url, this.images);
    const now = this.clock.now();
    const version =
      (await this.templates.latestVersion(body.nt, body.variant, body.locale)) +
      1;
    const row = await this.templates.create({
      nt: body.nt,
      variant: body.variant,
      locale: body.locale,
      version,
      title: body.title,
      body: body.body,
      cta: body.cta,
      imageUrl: body.image_url ?? null,
      tone: body.tone ?? null,
      status: TemplateStatus.DRAFT,
      createdBy: new Types.ObjectId(actor.id),
      approvedBy: null,
      approvedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    await this.audit.record({
      target: `notif:template:${body.nt}-${body.variant}-${body.locale}@v${version}`,
      before: null,
      after: {
        status: TemplateStatus.DRAFT,
        title: body.title,
        body: body.body,
      },
      reason: actor.reason ?? null,
    });
    return this.templateView(row);
  }

  async submitTemplate(id: string) {
    return this.moveTemplate(id, [TemplateStatus.DRAFT], {
      status: TemplateStatus.REVIEW,
    });
  }

  /** LEAD with a password re-check; the previous approved version is archived. */
  async approveTemplate(id: string, actor: Actor, password: string) {
    await this.assertPassword(actor.id, password);
    const row = await this.templateOr404(id);
    assertNotDrafter(row.createdBy, actor.id);
    const prev = await this.templates.approved(row.nt, row.variant, row.locale);
    const now = this.clock.now();
    const done = await this.moveTemplate(
      id,
      [TemplateStatus.DRAFT, TemplateStatus.REVIEW],
      {
        status: TemplateStatus.APPROVED,
        approvedBy: new Types.ObjectId(actor.id),
        approvedAt: now,
      },
    );
    if (prev && String(prev._id) !== id) {
      await this.templates.setStatus(prev._id, [TemplateStatus.APPROVED], {
        status: TemplateStatus.ARCHIVED,
        updatedAt: now,
      });
    }
    return done;
  }

  async archiveTemplate(id: string) {
    return this.moveTemplate(
      id,
      [TemplateStatus.DRAFT, TemplateStatus.REVIEW, TemplateStatus.APPROVED],
      { status: TemplateStatus.ARCHIVED },
    );
  }

  lint(body: {
    nt: string;
    title_en: string;
    body_en: string;
    cta_en?: string | null;
    title_ar?: string | null;
    body_ar?: string | null;
    cta_ar?: string | null;
    vars?: Record<string, string>;
  }): LintIssue[] {
    return lintCopy(body, body.vars);
  }

  // ── Campaigns (ADM-22/24/25) ──

  async listCampaigns(q: {
    status?: CampaignStatus[];
    nt?: string;
    page: number;
    limit: number;
  }) {
    const { rows, total } = await this.campaigns.list(q);
    return { data: rows.map((r) => this.campaignView(r)), total };
  }

  async getCampaign(id: string) {
    const row = await this.campaignOr404(id);
    return {
      ...this.campaignView(row),
      lint: this.lintCampaign(row),
      audience: await this.audienceSize(row.segmentId),
    };
  }

  async createCampaign(body: CampaignBody, actor: Actor) {
    const now = this.clock.now();
    const fields = await this.campaignFields(body);
    const row = await this.campaigns.create({
      ...fields,
      status: CampaignStatus.DRAFT,
      audienceSize: null,
      approvalsNeeded: 1,
      approvals: [],
      reviewComment: null,
      pauseReason: null,
      nextRunAt: null,
      counters: {},
      createdBy: new Types.ObjectId(actor.id),
      updatedBy: new Types.ObjectId(actor.id),
      createdAt: now,
      updatedAt: now,
    });
    await this.audit.record({
      target: `notif:campaign:${String(row._id)}`,
      before: null,
      after: { status: row.status, nt: row.nt, segment: row.segmentId },
      reason: actor.reason ?? null,
    });
    return this.campaignView(row);
  }

  async updateCampaign(id: string, body: CampaignBody, actor: Actor) {
    const row = await this.campaignOr404(id);
    const fields = await this.campaignFields(body);
    const updated = await this.campaigns.update(
      row._id,
      [CampaignStatus.DRAFT],
      {
        ...fields,
        updatedBy: new Types.ObjectId(actor.id),
        updatedAt: this.clock.now(),
      },
    );
    if (!updated) throw this.badState(row, 'edit');
    return this.campaignView(updated);
  }

  /** Lint must be clean and the segment targetable; 100k+ needs two approvers. */
  async submitCampaign(id: string, actor: Actor) {
    const row = await this.campaignOr404(id);
    const lint = this.lintCampaign(row);
    if (hasLintErrors(lint)) {
      throw new BadRequestException({ code: 'NOTIF_LINT', issues: lint });
    }
    // BF14: the test may have changed in the registry since the draft.
    if (row.expId) {
      await this.assertExperiment(
        row.expId,
        row.nt,
        row.copies.map((c) => c.variant),
      );
    }
    const audience = await this.audienceSize(row.segmentId);
    if (audience === null) {
      throw new BadRequestException({
        code: 'NOTIF_SEGMENT_UNAVAILABLE',
        message: `${row.segmentId}: ${findSegment(row.segmentId)?.missing ?? 'unknown segment'}`,
      });
    }
    const updated = await this.campaigns.update(
      row._id,
      [CampaignStatus.DRAFT],
      {
        status: CampaignStatus.IN_REVIEW,
        audienceSize: audience,
        approvalsNeeded: audience >= TWO_PERSON_AUDIENCE ? 2 : 1,
        approvals: [],
        reviewComment: null,
        updatedBy: new Types.ObjectId(actor.id),
        updatedAt: this.clock.now(),
      },
    );
    if (!updated) throw this.badState(row, 'submit');
    return this.campaignView(updated);
  }

  async approveCampaign(
    id: string,
    actor: Actor,
    password: string,
    comment?: string | null,
  ) {
    await this.assertPassword(actor.id, password);
    const row = await this.campaignOr404(id);
    if (row.status !== CampaignStatus.IN_REVIEW)
      throw this.badState(row, 'approve');
    assertNotDrafter(row.createdBy, actor.id);
    if (row.approvals.some((a) => a.by === actor.id)) {
      throw new ConflictException({
        code: 'NOTIF_SECOND_APPROVER_REQUIRED',
        message: 'A second, different approver is needed',
      });
    }
    const now = this.clock.now();
    const approval = {
      by: actor.id,
      role: actor.role,
      at: now,
      comment: comment ?? null,
    };
    const done = row.approvals.length + 1 >= row.approvalsNeeded;
    const firstDate = done ? this.firstRunDate(row.schedule, now) : null;
    if (done && !firstDate) {
      throw new BadRequestException({
        code: 'NOTIF_SCHEDULE_PAST',
        message: 'The schedule has no run left; reschedule it',
      });
    }
    const updated = await this.campaigns.update(
      row._id,
      [CampaignStatus.IN_REVIEW],
      done
        ? {
            status: CampaignStatus.SCHEDULED,
            nextRunAt: firstTarget(row, firstDate!),
            updatedAt: now,
          }
        : { updatedAt: now },
      { approvals: approval },
    );
    if (!updated) throw this.badState(row, 'approve');
    await this.audit.record({
      target: `notif:campaign:${id}`,
      before: { status: row.status, approvals: row.approvals.length },
      after: { status: updated.status, approvals: updated.approvals.length },
      reason: comment ?? null,
    });
    return this.campaignView(updated);
  }

  async requestChanges(id: string, comment: string) {
    const row = await this.campaignOr404(id);
    const updated = await this.campaigns.update(
      row._id,
      [CampaignStatus.IN_REVIEW],
      {
        status: CampaignStatus.DRAFT,
        reviewComment: comment,
        approvals: [],
        updatedAt: this.clock.now(),
      },
    );
    if (!updated) throw this.badState(row, 'return');
    return this.campaignView(updated);
  }

  async pauseCampaign(id: string, reason: string) {
    const row = await this.campaignOr404(id);
    const updated = await this.campaigns.update(
      row._id,
      [CampaignStatus.SCHEDULED, CampaignStatus.RUNNING],
      {
        status: CampaignStatus.PAUSED,
        pauseReason: reason,
        updatedAt: this.clock.now(),
      },
    );
    if (!updated) throw this.badState(row, 'pause');
    return this.campaignView(updated);
  }

  /** Resumes on the next owed run (a past one-shot run goes out at once). */
  async resumeCampaign(id: string) {
    const row = await this.campaignOr404(id);
    if (row.status !== CampaignStatus.PAUSED)
      throw this.badState(row, 'resume');
    const kill = await this.config.get('notif');
    if (!kill.global_enabled && row.channel === CampaignChannel.PUSH) {
      throw new ConflictException({
        code: 'NOTIF_KILL_SWITCH_ON',
        message: 'All push sending is stopped (kill switch)',
      });
    }
    const updated = await this.campaigns.update(
      row._id,
      [CampaignStatus.PAUSED],
      {
        status: row.nextRunAt
          ? CampaignStatus.SCHEDULED
          : CampaignStatus.COMPLETED,
        pauseReason: null,
        updatedAt: this.clock.now(),
      },
    );
    if (!updated) throw this.badState(row, 'resume');
    return this.campaignView(updated);
  }

  async cancelCampaign(id: string, reason: string) {
    const row = await this.campaignOr404(id);
    const updated = await this.campaigns.update(
      row._id,
      [
        CampaignStatus.DRAFT,
        CampaignStatus.IN_REVIEW,
        CampaignStatus.SCHEDULED,
        CampaignStatus.RUNNING,
        CampaignStatus.PAUSED,
      ],
      {
        status: CampaignStatus.CANCELLED,
        pauseReason: reason,
        nextRunAt: null,
        updatedAt: this.clock.now(),
      },
    );
    if (!updated) throw this.badState(row, 'cancel');
    return this.campaignView(updated);
  }

  /** A new window needs a new approval (Admin Panel Scheduler). */
  async rescheduleCampaign(
    id: string,
    schedule: CampaignSchedule,
    actor: Actor,
  ) {
    const row = await this.campaignOr404(id);
    const updated = await this.campaigns.update(
      row._id,
      [
        CampaignStatus.DRAFT,
        CampaignStatus.IN_REVIEW,
        CampaignStatus.SCHEDULED,
        CampaignStatus.PAUSED,
      ],
      {
        schedule,
        status:
          row.status === CampaignStatus.DRAFT
            ? CampaignStatus.DRAFT
            : CampaignStatus.IN_REVIEW,
        approvals: [],
        nextRunAt: null,
        updatedBy: new Types.ObjectId(actor.id),
        updatedAt: this.clock.now(),
      },
    );
    if (!updated) throw this.badState(row, 'reschedule');
    return this.campaignView(updated);
  }

  /** Builder "Caps preview": audience and its average pushes per day (last 7 days). */
  async capsPreview(segmentId: string) {
    const [audience, guardrails] = await Promise.all([
      this.audienceSize(segmentId),
      this.config.get('notif_guardrails'),
    ]);
    let avg: number | null = null;
    if (audience) {
      const sample = await this.scheduler.segmentPage(segmentId, null, PAGE);
      const recent = await this.sendLog.recentByUsers(sample, this.clock.now());
      const since = this.clock.now().getTime() - 7 * DAY;
      let n = 0;
      for (const list of recent.values()) {
        n += list.filter((r) => !r.capExempt && r.at.getTime() >= since).length;
      }
      avg = sample.length ? Math.round((n / sample.length / 7) * 10) / 10 : 0;
    }
    return {
      segment_id: segmentId,
      audience,
      avg_pushes_per_day: avg,
      caps: {
        daily: guardrails.daily_cap,
        weekly: guardrails.weekly_cap,
        fatigued: guardrails.weekly_cap_fatigued,
        overlap: guardrails.weekly_cap_overlap,
      },
      quiet_hours: guardrails.quiet_hours,
    };
  }

  // ── Test send (ADM-23b) ──

  async listTestDevices() {
    const rows = await this.testDevices.list();
    const tokens = await this.tokens.findByUsers(
      rows.map((r) => String(r.userId)),
    );
    return rows.map((r) => ({
      id: String(r._id),
      label: r.label,
      user_id: String(r.userId),
      devices: tokens
        .filter((t) => String(t.userId) === String(r.userId))
        .map((t) => ({
          platform: t.platform,
          app_version: t.appVersion,
          last_seen_at: t.lastSeenAt,
        })),
    }));
  }

  async addTestDevice(playerId: string, label: string, actor: Actor) {
    const user = await this.users.findUserByPlayerId(playerId, { _id: 1 });
    if (!user) throw new NotFoundException({ code: 'NOTIF_PLAYER_NOT_FOUND' });
    if ((await this.testDevices.count()) >= MAX_TEST_DEVICES) {
      throw new ConflictException({ code: 'NOTIF_TEST_DEVICES_FULL' });
    }
    const row = await this.testDevices.upsert({
      userId: user._id,
      label,
      createdBy: new Types.ObjectId(actor.id),
      createdAt: this.clock.now(),
    });
    return {
      id: String(row._id),
      label: row.label,
      user_id: String(row.userId),
    };
  }

  async removeTestDevice(id: string) {
    if (!(await this.testDevices.remove(id))) {
      throw new NotFoundException({ code: 'NOTIF_TEST_DEVICE_NOT_FOUND' });
    }
    return { removed: true };
  }

  /** 20 per staff member per hour; guardrails skipped; excluded from analytics. */
  async testSend(
    body: {
      template_id?: string;
      nt?: string;
      variant?: string;
      variables: Record<string, string>;
      device_ids: string[];
    },
    actor: Actor,
  ) {
    let nt = body.nt ?? '';
    let variant = body.variant ?? 'A';
    let copy: { title: string; body: string; image: string | null } | null =
      null;
    if (body.template_id) {
      const t = await this.templateOr404(body.template_id);
      nt = t.nt;
      variant = t.variant;
      copy = { title: t.title, body: t.body, image: t.imageUrl };
    } else {
      const item = findNt(nt);
      const v = item ? ntVariant(item, variant) : null;
      if (!v)
        throw new NotFoundException({
          code: 'NOTIF_NO_COPY',
          message: `${nt} ${variant} has no copy`,
        });
      copy = { title: v.title, body: v.body, image: null };
    }
    const item = findNt(nt);
    if (!item) throw new NotFoundException({ code: 'NOTIF_UNKNOWN_NT' });
    const devices = await this.testDevices.findByIds(body.device_ids);
    if (devices.length !== new Set(body.device_ids).size) {
      throw new BadRequestException({
        code: 'NOTIF_NOT_TEST_DEVICE',
        message: 'Only allow-listed test devices',
      });
    }
    await this.consumeTestQuota(actor.id, devices.length);
    const quota = await this.testQuota(actor.id);
    const ref = `test:${randomUUID()}`;
    const results = await this.send.sendMany(
      devices.map((d) => ({
        userId: String(d.userId),
        nt,
        variant,
        vars: body.variables,
        triggerRef: ref,
        copy: {
          en: { title: copy.title, body: copy.body },
          imageUrl: copy.image,
        },
        isTest: true,
      })),
    );
    return {
      payload: {
        notification: { title: copy.title, body: copy.body, image: copy.image },
        data: {
          nt,
          category: item.category,
          deeplink: deeplinkOf(item.deeplink, body.variables),
          variant,
        },
        android: { channel_id: item.category },
      },
      results: results.map((r, i) => ({
        device_id: String(devices[i]._id),
        label: devices[i].label,
        outcome: r.outcome,
        reason: r.reason,
        send_id: r.sendId,
      })),
      transport_live: this.send.transportLive,
      quota,
    };
  }

  /**
   * BF34b #14 (N-08) · 23b "N of 20 this hour": this staff member's test
   * sends in the current hour (the same Redis counter the limit uses).
   */
  async testQuota(staffId: string): Promise<{
    limit: number;
    used: number;
    remaining: number;
    resets_at: string;
  }> {
    const now = this.clock.now();
    const raw = await this.redis.get(this.testQuotaKey(staffId, now));
    const used = Math.max(0, Number(raw) || 0);
    const resets = new Date(now);
    resets.setUTCMinutes(0, 0, 0);
    resets.setUTCHours(resets.getUTCHours() + 1);
    return {
      limit: TEST_SENDS_PER_HOUR,
      used: Math.min(used, TEST_SENDS_PER_HOUR),
      remaining: Math.max(0, TEST_SENDS_PER_HOUR - used),
      resets_at: resets.toISOString(),
    };
  }

  // ── Segments (ADM-27) ──

  /**
   * BF34b NEW-15: each segment with its count and refresh status. Segments
   * the server can resolve are counted now (`live`); the rest take the
   * warehouse count (`warehouse`, BigQuery-backed) or show `not_connected`
   * until the import (A26) exists. Warehouse counts are display-only: those
   * segments stay untargetable until `available`.
   */
  async segments() {
    const read = this.warehouse ? await this.warehouse.segmentCounts() : null;
    const now = this.clock.now().toISOString();
    return Promise.all(
      NOTIF_SEGMENTS.map(async (s) => {
        if (s.available) {
          return {
            ...s,
            players: await this.audienceSize(s.id),
            refresh_status: {
              state: 'live' as const,
              source: 'server' as const,
              refreshed_at: now,
            },
          };
        }
        const count = read?.rows?.[s.id];
        return {
          ...s,
          players: count ?? null,
          refresh_status:
            count !== undefined && read
              ? {
                  state: 'warehouse' as const,
                  source: read.source,
                  refreshed_at: read.refreshed_at,
                }
              : {
                  state: 'not_connected' as const,
                  source: read?.source ?? 'none',
                  refreshed_at: null,
                },
        };
      }),
    );
  }

  /** Audience size + 20 pseudonymised sample ids (API sheet). */
  async segmentPreview(id: string) {
    const seg = findSegment(id);
    if (!seg) throw new NotFoundException({ code: 'NOTIF_UNKNOWN_SEGMENT' });
    const count = await this.audienceSize(id);
    const sample = seg.available
      ? await this.scheduler.segmentPage(id, null, 20)
      : [];
    return {
      ...seg,
      count,
      sample: sample.map((u) =>
        createHash('sha256').update(`seg:${u}`).digest('hex').slice(0, 12),
      ),
    };
  }

  // ── Kill switch (ADM-26) ──

  async killSwitchState() {
    const [state, today] = await Promise.all([
      this.config.getActive('notif', { fresh: true }),
      this.sendLog.sentByCategorySince(this.clock.startOfDay()),
    ]);
    return {
      version: state.version,
      global_enabled: state.payload.global_enabled,
      categories: NOTIF_CATEGORIES.map((c) => ({
        category: c,
        enabled: state.payload.categories[c],
        sends_today: today[c] ?? 0,
      })),
    };
  }

  /**
   * Flips the global or one category flag (ADMIN, password re-check,
   * mandatory reason). A global stop also pauses running campaigns
   * (Kill switch path: flag + campaign status).
   */
  async killSwitch(
    body: {
      scope: 'global' | NotifCategory;
      enabled: boolean;
      reason: string;
      password: string;
    },
    actor: Actor,
  ) {
    await this.assertPassword(actor.id, body.password);
    const current = (await this.config.getActive('notif', { fresh: true }))
      .payload;
    const next: NotifConfig = {
      global_enabled: current.global_enabled,
      categories: { ...current.categories },
    };
    if (body.scope === 'global') next.global_enabled = body.enabled;
    else next.categories[body.scope] = body.enabled;
    const configActor = { actorId: actor.id, reason: body.reason };
    const draft = await this.config.createDraft('notif', next, configActor);
    await this.config.activate('notif', draft.version, configActor);
    let paused = 0;
    if (body.scope === 'global' && !body.enabled) {
      paused = await this.campaigns.pauseAllActive(
        `kill switch: ${body.reason}`,
        this.clock.now(),
      );
    }
    // Ashish Q15 / reply row 24: audit row (config activation above) + an
    // email to the Live Ops manager; no team-channel post at launch.
    await this.mailer?.send({
      template: 'notif_kill_switch',
      role: 'live_ops_manager',
      ref: `config:notif:v${draft.version}`,
      vars: {
        scope: body.scope,
        state: body.enabled ? 'ON (sending)' : 'OFF (stopped)',
        campaigns_paused: paused,
        actor_role: actor.role,
        reason: body.reason,
        at: riyadhTime(this.clock.now()),
      },
    });
    return { ...(await this.killSwitchState()), campaigns_paused: paused };
  }

  // ── Guardrails (ADM-29; edits go through T35 config/admin) ──

  async guardrails() {
    const [g, windows, kill] = await Promise.all([
      this.config.getActive('notif_guardrails', { fresh: true }),
      this.config.getActive('calendar_windows', { fresh: true }),
      this.config.get('notif'),
    ]);
    return {
      guardrails: { version: g.version, ...g.payload },
      calendar_windows: { version: windows.version, ...windows.payload },
      kill_switch: kill,
      /** Fixed GDD rules, shown read-only on ADM-29. */
      fixed_rules: {
        ramadan_window: RAMADAN_WINDOW,
        dedupe_hours: DEDUPE_HOURS,
        priority_slot_hours: COLLISION_SLOT_HOURS,
        priority: 'P0 transactional > P0 economy/liveops > P1 > P2',
        uninstall_guard:
          'Over 0.1% within 24 h → auto-pause (needs the analytics uninstall signal)',
        fallback_tz: NOTIF_FALLBACK_TZ,
      },
      edit_via: {
        guardrails:
          'POST /config/admin/notif_guardrails/drafts (ADMIN, reason required)',
        calendar_windows:
          'POST /config/admin/calendar_windows/drafts (ADMIN, reason required)',
      },
    };
  }

  // ── Live monitor (ADM-25) ──

  async monitor() {
    const now = this.clock.now();
    const { rows } = await this.campaigns.list({
      status: [
        CampaignStatus.RUNNING,
        CampaignStatus.SCHEDULED,
        CampaignStatus.PAUSED,
      ],
      page: 1,
      limit: 100,
    });
    // BF34b NEW-16: Captains who turned push / the category off within the
    // opt-out window of this campaign's push (KPI "Category opt-out rate");
    // the window is `notif_guardrails.opt_out_window_h`, 24 h (§103 #4).
    const guard = await this.config.get('notif_guardrails');
    const windowH = guard.opt_out_window_h;
    const spikeFrom = new Date(
      now.getTime() - guard.error_spike_window_min * 60 * 1000,
    );
    const shares = this.optouts
      ? await this.optouts.perCampaign(
          rows.map((r) => r._id),
          windowH * 60 * 60,
        )
      : null;
    const campaigns = await Promise.all(
      rows.map(async (r) => {
        const counts = await this.sendLog.countsFor({
          campaignId: r._id,
          isTest: false,
        });
        const events = await this.events.countsForCampaign(String(r._id));
        const sent = counts.outcomes[SendOutcome.SENT] ?? 0;
        const failed = counts.outcomes[SendOutcome.FAILED] ?? 0;
        const recent = await this.sendLog.countsFor({
          campaignId: r._id,
          isTest: false,
          at: { $gte: spikeFrom },
        });
        const recentSent = recent.outcomes[SendOutcome.SENT] ?? 0;
        const recentFailed = recent.outcomes[SendOutcome.FAILED] ?? 0;
        const opened = Object.values(events).reduce((n, e) => n + e.opened, 0);
        const received = Object.values(events).reduce(
          (n, e) => n + e.received,
          0,
        );
        return {
          ...this.campaignView(r),
          sent,
          delivered: received,
          opened,
          errors: failed,
          error_rate: sent + failed ? failed / (sent + failed) : 0,
          opt_outs: counts.reasons[SuppressReason.OPT_OUT] ?? 0,
          opt_out_events_window: shares ? (shares[String(r._id)] ?? 0) : null,
          /**
           * ADM-25 error spike (Ashish 2026-12-01 row 13): FCM failures in
           * the guardrail window; over `threshold` (once `min_sends` have
           * gone out in it) the scheduler auto-pauses the campaign.
           */
          error_spike: {
            window_min: guard.error_spike_window_min,
            sent: recentSent,
            errors: recentFailed,
            error_rate:
              recentSent + recentFailed
                ? recentFailed / (recentSent + recentFailed)
                : 0,
            threshold: guard.error_spike_fail_pct / 100,
            min_sends: guard.error_spike_min_sends,
          },
          suppressed: counts.reasons,
          /** Needs the uninstall signal from analytics (X.3.22). */
          uninstall_guard: null,
        };
      }),
    );
    return {
      campaigns,
      opt_out_window_h: windowH,
      per_minute: await this.sendLog.perMinute(
        new Date(now.getTime() - 60 * 60 * 1000),
      ),
      queue: await this.queue.counts(),
      batch_size: 500,
      transport_live: this.send.transportLive,
    };
  }

  /**
   * BF34b NEW-16 · ADM-25 opt-out ticker: the latest push / category
   * turn-offs (no player shown) and the counts per scope for the last hour
   * and day.
   */
  async optoutTicker(limit = 50) {
    if (!this.optouts) return { events: [], last_60m: {}, last_24h: {} };
    const now = this.clock.now().getTime();
    const [rows, hour, day] = await Promise.all([
      this.optouts.recent(Math.min(Math.max(limit, 1), 100)),
      this.optouts.countsSince(new Date(now - HOUR)),
      this.optouts.countsSince(new Date(now - DAY)),
    ]);
    return {
      events: rows.map((r) => ({
        scope: r.scope,
        at: r.at.toISOString(),
        campaign_id: r.lastCampaignId ? String(r.lastCampaignId) : null,
        nt: r.lastNt,
        since_push_s: r.sincePushS,
      })),
      last_60m: hour,
      last_24h: day,
    };
  }

  // ── Scheduler calendar (ADM-24) ──

  async calendar(month: string) {
    const [y, m] = month.split('-').map(Number);
    const from = new Date(Date.UTC(y, m - 1, 1));
    const to = new Date(Date.UTC(y, m, 1));
    const items: { date: string; label: string; kind: string; ref?: string }[] =
      [];
    const days = Math.round((to.getTime() - from.getTime()) / DAY);
    const first = from.toISOString().slice(0, 10);

    for (const c of await this.campaigns.inRange(from, to)) {
      let d =
        c.schedule.mode === 'once'
          ? (c.schedule.day ?? c.schedule.at?.slice(0, 10) ?? null)
          : nextDate(
              c,
              c.nextRunAt ? localClock(c.nextRunAt, 'Asia/Riyadh').date : first,
            );
      for (let guard = 0; d && guard < 40; guard++) {
        if (d >= first && d < to.toISOString().slice(0, 10)) {
          items.push({
            date: d,
            label: `${c.nt} · ${c.name}`,
            kind: 'campaign',
            ref: String(c._id),
          });
        }
        if (c.schedule.mode === 'once') break;
        d = nextDate(c, addDays(d, 1));
        if (d && d >= to.toISOString().slice(0, 10)) break;
      }
    }
    // Recurring system sends.
    for (let i = 0; i < days; i++) {
      const date = addDays(first, i);
      const wd = ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
      if (wd === 1)
        items.push({ date, label: 'NT-033 Weekly payday', kind: 'system' });
    }
    const season = await this.sources.currentSeason(this.clock.now());
    if (season) {
      const end = season.endDate.getTime();
      const mark = (t: number, label: string, kind = 'system') => {
        const date = new Date(t).toISOString().slice(0, 10);
        if (t >= from.getTime() && t < to.getTime())
          items.push({ date, label, kind });
      };
      mark(end - 7 * DAY, 'NT-008 T-7d');
      mark(end - DAY, 'NT-008 T-24h');
      mark(end, 'Season end', 'marker');
      mark(end + DAY / 2, 'NT-034 Results');
      mark(end + DAY / 2, 'NT-031 if changed');
      mark(end - 3 * DAY, 'Cap 8 week', 'cap');
    }
    const windows = await this.config.get('calendar_windows');
    return {
      month,
      items: items.sort((a, b) => a.date.localeCompare(b.date)),
      ramadan: windows.ramadan,
      freeze_windows: windows.freeze_windows,
    };
  }

  /**
   * TC-887 · ADM-24 drag preview (Notifications caps; Ashish §65): the
   * campaigns already on `date` and, for each, how many players are in both
   * audiences; plus how many players would get more campaign sends that day
   * than the daily cap. Counts real segment members (Mongo segments only; a
   * segment that cannot be listed counts 0 and is named in `uncounted`).
   */
  async clash(id: string, date: string) {
    const row = await this.campaignOr404(id);
    const [cal, guardrails] = await Promise.all([
      this.calendar(date.slice(0, 7)),
      this.config.get('notif_guardrails'),
    ]);
    const others = [
      ...new Set(
        cal.items
          .filter(
            (i) =>
              i.kind === 'campaign' && i.date === date && i.ref && i.ref !== id,
          )
          .map((i) => i.ref as string),
      ),
    ];
    const rows = (
      await Promise.all(others.map((ref) => this.campaigns.findById(ref)))
    ).filter((r): r is CampaignRow => !!r);
    const members = new Map<string, Set<string>>();
    const uncounted: string[] = [];
    const membersOf = async (segmentId: string): Promise<Set<string>> => {
      const known = members.get(segmentId);
      if (known) return known;
      const set = new Set<string>();
      if (findSegment(segmentId)?.available) {
        let after: string | null = null;
        for (;;) {
          const page = await this.scheduler.segmentPage(
            segmentId,
            after,
            5_000,
          );
          for (const u of page) set.add(u);
          if (page.length < 5_000) break;
          after = page[page.length - 1];
        }
      } else {
        uncounted.push(segmentId);
      }
      members.set(segmentId, set);
      return set;
    };
    const moving = await membersOf(row.segmentId);
    const perPlayer = new Map<string, number>();
    for (const u of moving) perPlayer.set(u, 1);
    const campaigns: {
      id: string;
      name: string;
      nt: string;
      segment_id: string;
      shared_players: number;
    }[] = [];
    for (const other of rows) {
      const set = await membersOf(other.segmentId);
      let shared = 0;
      for (const u of set) {
        if (moving.has(u)) shared++;
        perPlayer.set(u, (perPlayer.get(u) ?? 0) + 1);
      }
      campaigns.push({
        id: String(other._id),
        name: other.name,
        nt: other.nt,
        segment_id: other.segmentId,
        shared_players: shared,
      });
    }
    let overCap = 0;
    for (const [u, n] of perPlayer) {
      if (moving.has(u) && n > guardrails.daily_cap) overCap++;
    }
    return {
      campaign_id: id,
      date,
      audience: moving.size,
      daily_cap: guardrails.daily_cap,
      campaigns,
      shared_players: campaigns.reduce((n, c) => n + c.shared_players, 0),
      players_over_daily_cap: overCap,
      uncounted: [...new Set(uncounted)],
    };
  }

  // ── Analytics (ADM-28) ──

  async scorecard(id: string) {
    const row = await this.campaignOr404(id);
    const counts = await this.sendLog.countsFor({
      campaignId: row._id,
      isTest: false,
    });
    const events = await this.events.countsForCampaign(id);
    const variants = Object.keys({ ...counts.variants, ...events }).sort();
    return {
      campaign: this.campaignView(row),
      variants: variants.map((v) => ({
        variant: v,
        sent: counts.variants[v]?.[SendOutcome.SENT] ?? 0,
        delivered: events[v]?.received ?? 0,
        opened: events[v]?.opened ?? 0,
        deep_link: events[v]?.deeplink_landed ?? 0,
        dismissed: events[v]?.dismissed ?? 0,
        /** Conversion and uplift need the analytics transport (X.3.22, M25). */
        converted: null,
        /** BF34b #14 (N-16): sends held because the Captain opted out. */
        opt_out: counts.variantReasons[v]?.[SuppressReason.OPT_OUT] ?? 0,
      })),
      holdout: counts.reasons[SuppressReason.HOLDOUT] ?? 0,
      uplift: null,
      opt_out: counts.reasons[SuppressReason.OPT_OUT] ?? 0,
    };
  }

  async categoryHealth() {
    const now = this.clock.now();
    const since = new Date(now.getTime() - 30 * DAY);
    const trendSince = new Date(now.getTime() - TREND_WEEKS * 7 * DAY);
    const [health, g, optouts, trend] = await Promise.all([
      this.profiles.categoryHealth(),
      this.config.get('notif_guardrails'),
      this.sendLog.suppressedByCategory(SuppressReason.OPT_OUT, since),
      this.sendLog.suppressedByCategoryWeekly(
        SuppressReason.OPT_OUT,
        trendSince,
        TREND_WEEKS,
      ),
    ]);
    const quiet = await this.sendLog.countQuietViolations(
      since,
      toMinutes(g.quiet_hours.start),
      toMinutes(g.quiet_hours.end),
    );
    const base = health.total || 1;
    return {
      players: health.total,
      opted_in: health.granted / base,
      push_on: health.pushOn / base,
      fatigued: health.fatigued / base,
      quiet_hour_violations_30d: quiet,
      categories: NOTIF_CATEGORIES.map((c) => ({
        category: c,
        opt_in: (health.total - health.off[c]) / base,
        opt_out: health.off[c] / base,
        suppressed_optout_30d: optouts[c] ?? 0,
        /**
         * BF34b #14 (N-18): pushes held by opt-out per week, oldest first
         * (the last 4 weeks). A trend of the opt-out share itself needs the
         * category on/off history, which is not stored.
         */
        suppressed_optout_weekly:
          trend[c] ?? new Array<number>(TREND_WEEKS).fill(0),
      })),
      trend_weeks_from: trendSince.toISOString(),
    };
  }

  // ── Helpers ──

  /**
   * Password re-check for approvals and the kill switch (admin sign-in is
   * username + password; decision 2026-10-22). 403 when it does not match.
   */
  async assertPassword(userId: string, password: string): Promise<void> {
    const link = await this.authProviders.findByUserIdAndAuthType(
      userId,
      AuthType.EMAIL,
    );
    const hash = (link?.metaData as { password?: string } | undefined)
      ?.password;
    if (!hash || !password || !(await bcrypt.compare(password, hash))) {
      throw new ForbiddenException({
        code: 'NOTIF_PASSWORD_MISMATCH',
        message: 'Password does not match',
      });
    }
  }

  private testQuotaKey(staffId: string, now: Date): string {
    return `notif:test-send:${staffId}:${now.toISOString().slice(0, 13)}`;
  }

  private async consumeTestQuota(staffId: string, n: number) {
    const key = this.testQuotaKey(staffId, this.clock.now());
    const used = await this.redis.incrby(key, n);
    if (used === n) await this.redis.expire(key, 3600);
    if (used > TEST_SENDS_PER_HOUR) {
      throw new HttpException(
        {
          code: 'NOTIF_TEST_QUOTA',
          message: `${TEST_SENDS_PER_HOUR} test sends per hour`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async audienceSize(segmentId: string): Promise<number | null> {
    const seg = findSegment(segmentId);
    if (!seg?.available) return null;
    if (segmentId === 'SG-01')
      return this.sources.countNewPlayers(this.clock.now());
    let n = 0;
    let after: string | null = null;
    for (;;) {
      const page = await this.scheduler.segmentPage(segmentId, after, 5_000);
      n += page.length;
      if (page.length < 5_000) return n;
      after = page[page.length - 1];
    }
  }

  /** Copy per variant: the approved template (EN required, AR optional), else the GDD copy. */
  private async campaignFields(body: CampaignBody) {
    const item = findNt(body.nt);
    if (!item) throw new NotFoundException({ code: 'NOTIF_UNKNOWN_NT' });
    if (body.channel === CampaignChannel.PUSH && !item.push) {
      throw new BadRequestException({
        code: 'NOTIF_NOT_PUSH',
        message: `${body.nt} is not a push type`,
      });
    }
    if (!findSegment(body.segment_id)) {
      throw new BadRequestException({ code: 'NOTIF_UNKNOWN_SEGMENT' });
    }
    const copies: CampaignCopy[] = [];
    if (body.channel === CampaignChannel.PUSH) {
      for (const v of body.variants) {
        const [en, ar] = await Promise.all([
          this.templates.approved(body.nt, v, TemplateLocale.EN),
          this.templates.approved(body.nt, v, TemplateLocale.AR),
        ]);
        const gdd = ntVariant(item, v);
        if (!en && !gdd) {
          throw new BadRequestException({
            code: 'NOTIF_NO_COPY',
            message: `${body.nt} variant ${v} has no approved template and no GDD copy`,
          });
        }
        copies.push({
          variant: v,
          template_en: en ? String(en._id) : null,
          template_ar: ar ? String(ar._id) : null,
          title_en: en?.title ?? gdd!.title,
          body_en: en?.body ?? gdd!.body,
          cta_en: en?.cta ?? gdd!.cta,
          title_ar: ar?.title ?? null,
          body_ar: ar?.body ?? null,
          cta_ar: ar?.cta ?? null,
          image_url: en?.imageUrl ?? null,
        });
      }
    }
    if (body.exp_id) {
      await this.assertExperiment(body.exp_id, body.nt, body.variants);
    }
    return {
      name: body.name,
      nt: body.nt,
      channel: body.channel,
      copies,
      splitPercent: body.split_percent,
      expId: body.exp_id,
      holdoutPercent: body.holdout_percent,
      vars: body.vars,
      notice: body.notice
        ? { en: body.notice.en, ar: body.notice.ar ?? null }
        : null,
      deeplink: body.deeplink,
      segmentId: body.segment_id,
      schedule: body.schedule,
    };
  }

  /** BF14: `exp_id` must be a campaign test of this NT whose variants match the copies. */
  private async assertExperiment(
    expId: string,
    nt: string,
    variants: string[],
  ): Promise<void> {
    const error = campaignExperimentError(
      await this.config.get('ab'),
      expId,
      nt,
      variants,
    );
    if (error) {
      throw new BadRequestException({
        code: 'NOTIF_BAD_EXPERIMENT',
        message: error,
      });
    }
  }

  /**
   * BF14 Campaign Builder picker: the campaign tests (AB Testing #19) with
   * their registry entry (the `ab` config, which Kanak's M26 experiment
   * screens write). `in_registry` false = not created there yet.
   */
  async campaignExperiments() {
    const ab = await this.config.get('ab');
    return Object.entries(CAMPAIGN_EXPERIMENTS).map(([expId, nt]) => {
      const exp = ab.experiments.find((e) => e.exp_id === expId);
      return {
        exp_id: expId,
        nt,
        in_registry: !!exp,
        name: exp?.name ?? null,
        layer: exp?.layer ?? null,
        state: exp?.state ?? null,
        traffic_bp: exp?.traffic_bp ?? null,
        control: controlVariantOf(exp) ?? null,
        variants: (exp?.variants ?? []).map((v) => ({
          id: v.id,
          control: v.control,
          weight_bp: v.weight_bp,
        })),
      };
    });
  }

  private lintCampaign(row: CampaignRow): LintIssue[] {
    if (row.channel === CampaignChannel.INBOX) {
      return lintCopy(
        { nt: row.nt, title_en: 'notice', body_en: row.notice?.en ?? '' },
        row.vars,
      ).filter((i) => i.code !== 'arabic_optional');
    }
    const vars = { ...row.vars };
    return row.copies.flatMap((c) =>
      lintCopy(
        {
          nt: row.nt,
          title_en: c.title_en,
          body_en: c.body_en,
          cta_en: c.cta_en,
          title_ar: c.title_ar,
          body_ar: c.body_ar,
          cta_ar: c.cta_ar,
        },
        vars,
      ),
    );
  }

  private firstRunDate(s: CampaignSchedule, now: Date): string | null {
    if (s.mode === 'once') {
      if (!s.local_time)
        return s.at && Date.parse(s.at) > now.getTime() - DAY ? 'once' : null;
      return s.day && s.day >= addDays(localClock(now, 'Etc/GMT+12').date, 0)
        ? s.day
        : null;
    }
    const today = localClock(
      now,
      s.local_time ? 'Etc/GMT+12' : 'Asia/Riyadh',
    ).date;
    return nextDate({ schedule: s }, today);
  }

  private async moveTemplate(
    id: string,
    from: TemplateStatus[],
    set: Partial<{
      status: TemplateStatus;
      approvedBy: Types.ObjectId;
      approvedAt: Date;
    }>,
  ) {
    const row = await this.templateOr404(id);
    const updated = await this.templates.setStatus(row._id, from, {
      ...set,
      updatedAt: this.clock.now(),
    });
    if (!updated) {
      throw new ConflictException({
        code: 'NOTIF_BAD_STATE',
        message: `template is ${row.status}`,
      });
    }
    await this.audit.record({
      target: `notif:template:${row.nt}-${row.variant}-${row.locale}@v${row.version}`,
      before: { status: row.status },
      after: { status: updated.status },
      reason: null,
    });
    return this.templateView(updated);
  }

  private async templateOr404(id: string): Promise<TemplateRow> {
    const row = await this.templates.findById(id);
    if (!row) throw new NotFoundException({ code: 'NOTIF_TEMPLATE_NOT_FOUND' });
    return row;
  }

  private async campaignOr404(id: string): Promise<CampaignRow> {
    const row = await this.campaigns.findById(id);
    if (!row) throw new NotFoundException({ code: 'NOTIF_CAMPAIGN_NOT_FOUND' });
    return row;
  }

  private badState(row: CampaignRow, action: string) {
    return new ConflictException({
      code: 'NOTIF_BAD_STATE',
      message: `cannot ${action} a ${row.status} campaign`,
    });
  }

  private templateView(r: TemplateRow) {
    return {
      id: String(r._id),
      nt: r.nt,
      variant: r.variant,
      locale: r.locale,
      version: r.version,
      title: r.title,
      body: r.body,
      cta: r.cta,
      image_url: r.imageUrl,
      tone: r.tone,
      status: r.status,
      created_by: r.createdBy ? String(r.createdBy) : null,
      approved_by: r.approvedBy ? String(r.approvedBy) : null,
      approved_at: r.approvedAt?.toISOString() ?? null,
      created_at: r.createdAt.toISOString(),
      lint: lintCopy({
        nt: r.nt,
        title_en: r.locale === TemplateLocale.EN ? r.title : 'x',
        body_en: r.locale === TemplateLocale.EN ? r.body : 'x',
      }).filter((i) => i.code !== 'arabic_optional'),
    };
  }

  private campaignView(r: CampaignRow) {
    return {
      id: String(r._id),
      name: r.name,
      nt: r.nt,
      category: findNt(r.nt)?.category ?? null,
      channel: r.channel,
      copies: r.copies,
      split_percent: r.splitPercent,
      exp_id: r.expId ?? null,
      holdout_percent: r.holdoutPercent,
      vars: r.vars,
      notice: r.notice,
      deeplink: r.deeplink ?? findNt(r.nt)?.deeplink ?? null,
      segment_id: r.segmentId,
      schedule: r.schedule,
      status: r.status,
      audience_size: r.audienceSize,
      approvals_needed: r.approvalsNeeded,
      approvals: r.approvals.map((a) => ({
        ...a,
        at: new Date(a.at).toISOString(),
      })),
      review_comment: r.reviewComment,
      pause_reason: r.pauseReason,
      next_run_at: r.nextRunAt?.toISOString() ?? null,
      counters: r.counters,
      created_by: String(r.createdBy),
      created_at: r.createdAt.toISOString(),
      updated_at: r.updatedAt.toISOString(),
    };
  }
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * BF61 (Lobby Config #11, Ashish 2026-12-14): for every approval the login
 * that drafted the change can never approve it.
 */
function assertNotDrafter(
  drafter: Types.ObjectId | null | undefined,
  actorId: string,
): void {
  if (drafter && String(drafter) === actorId) {
    throw new ForbiddenException({
      code: 'NOTIF_SELF_APPROVAL',
      message: 'The login that drafted this cannot approve it',
    });
  }
}
