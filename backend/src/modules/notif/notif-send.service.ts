import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import { AbService } from '@/modules/config/ab.service';
import {
  AB_HOLDOUT_VARIANT,
  AB_NOTIF_CAP_EXP,
  AB_NOTIF_CAP_PARAM,
} from '@/modules/config/keys/ab.schema';
import { AnalyticsExposureService } from '@/modules/analytics/analytics-exposure.service';
import { inRamadan } from '@/modules/config/keys/calendar-windows.schema';
import type { NotifConfig } from '@/modules/config/keys/notif.schema';
import type { NotifGuardrails } from '@/modules/config/keys/notif-guardrails.schema';
import { GameSettingService } from '@/modules/game-setting/game-setting.service';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { SocketService } from '@/modules/socket/socket.service';
import {
  findNt,
  fillVars,
  isCapExempt,
  ntVariant,
  priorityBand,
  varsIn,
} from './notif.catalog';
import {
  NOTIF_FALLBACK_TZ,
  capTestExposurePoint,
  decide,
  inNotifHoldout,
  localClock,
  zoneOf,
} from './notif-policy';
import { NotifQueueService, type NotifJobName } from './notif-queue.service';
import {
  DEAD_TOKEN_CODES,
  FCM_BATCH_SIZE,
  FCM_TRANSPORT,
  type FcmMessage,
  type FcmResult,
  type FcmTransport,
  TRANSIENT_CODES,
} from './fcm/fcm.transport';
import { DeviceTokenRepository } from './repositories/device-token.repository';
import { NotifProfileRepository } from './repositories/notif-profile.repository';
import { SendLogRepository } from './repositories/send-log.repository';
import type { SendLog } from './schemas/send-log.schema';
import {
  FatigueState,
  NOTIF_PUSH_EVENT,
  SendOutcome,
  SuppressReason,
} from './types/notif.types';

const MAX_ATTEMPTS = 3;
const MAX_VAR_CHARS = 120;

/** Copy in both languages; Arabic optional in Phase 1. */
export interface SendCopy {
  en: { title: string; body: string; cta?: string | null };
  ar?: { title: string; body: string; cta?: string | null } | null;
  imageUrl?: string | null;
}

/** One push for one Captain. */
export interface SendRequest {
  userId: string;
  nt: string;
  /** Catalog variant (A, B …); copy comes from the catalog unless `copy` is given. */
  variant?: string | null;
  vars?: Record<string, string | number>;
  /** Source event id; user + NT + trigger_ref is the dedupe key (Rules #9). */
  triggerRef: string;
  copy?: SendCopy;
  /** `sultanx://…` or a catalog route; defaults to the catalog deep link. */
  deeplink?: string | null;
  campaignId?: string | null;
  templateId?: string | null;
  /** A campaign send: the permanent holdout applies. */
  holdoutPercent?: number | null;
  /** A deferred (quiet / Ramadan) send dies after this. */
  expiresAt?: string | null;
  /** Shift into the next allowed window instead of dropping (default true). */
  allowDefer?: boolean;
  /** Test send: no guardrails, no analytics (ADM-23b). */
  isTest?: boolean;
}

export interface SendResult {
  userId: string;
  sendId: string | null;
  outcome: SendOutcome;
  reason: SuppressReason | null;
}

interface RetryJob {
  sendId: string;
  attempt: number;
  messages: FcmMessage[];
  delivered: number;
}

interface Batch {
  now: Date;
  killSwitch: NotifConfig;
  guardrails: NotifGuardrails;
  ramadan: boolean;
  overlapWeek: boolean;
}

/**
 * The only path to FCM (Architecture "Send service"). Per push, in order:
 * kill switch → (campaign holdout) → caps + priority slot → quiet hours
 * (Captain's local zone) → Ramadan window → dedupe → category opt-outs →
 * tokens. Suppressions are logged with their reason; quiet hours and the
 * Ramadan window shift the push to the next allowed minute when it has not
 * expired yet. Batches of 500 go through firebase-admin `sendEach`; dead
 * tokens are deleted, 5xx are retried with jitter and dead-lettered after 3.
 * Inbox rows are written by the callers (NotifTriggerService) and never
 * depend on a push decision.
 */
@Injectable()
export class NotifSendService implements OnModuleInit {
  private readonly logger = new Logger(NotifSendService.name);

  constructor(
    @Inject(FCM_TRANSPORT) private readonly fcm: FcmTransport,
    private readonly tokens: DeviceTokenRepository,
    private readonly profiles: NotifProfileRepository,
    private readonly sendLog: SendLogRepository,
    private readonly queue: NotifQueueService,
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettings: GameSettingService,
    @Inject(forwardRef(() => SocketService))
    private readonly socket: SocketService,
    @Optional() private readonly ab?: AbService,
    @Optional() private readonly exposures?: AnalyticsExposureService,
  ) {}

  /**
   * EX-036 (Notifications EX-07, LY-05): this Captain's arm of the daily cap
   * test; the global holdout while the test runs (variant `holdout`, live
   * cap); else null (not in it, paused, registry unreadable → live cap, no
   * exposure). `cap` is null on the control arm and the holdout.
   */
  private async capTest(
    userId: string,
  ): Promise<{ variant: string; cap: number | null } | null> {
    const a = await this.ab?.experimentFor(userId, AB_NOTIF_CAP_EXP);
    if (a) {
      const cap = a.params[AB_NOTIF_CAP_PARAM];
      return { variant: a.variant, cap: typeof cap === 'number' ? cap : null };
    }
    if (await this.ab?.holdoutFor(userId, AB_NOTIF_CAP_EXP)) {
      return { variant: AB_HOLDOUT_VARIANT, cap: null };
    }
    return null;
  }

  onModuleInit(): void {
    this.queue.setHandler((name, data) => this.runJob(name, data));
  }

  /** False while the stub transport is in use (`FCM_SEND_ENABLED` not `true`). */
  get transportLive(): boolean {
    return this.fcm.live;
  }

  /** Queues one push (server events; at-least-once, deduped by the claim key). */
  async enqueue(req: SendRequest, delayMs = 0): Promise<void> {
    try {
      await this.queue.add('send', req, {
        jobId: delayMs > 0 ? undefined : jobIdOf(req),
        delayMs,
      });
    } catch (err) {
      this.logger.error(`notif enqueue ${req.nt}: ${String(err)}`);
    }
  }

  async runJob(name: NotifJobName, data: unknown): Promise<void> {
    if (name === 'retry') {
      await this.retry(data as RetryJob);
      return;
    }
    await this.sendMany([data as SendRequest]);
  }

  /** Evaluates and sends a batch of pushes (one Captain each). */
  async sendMany(requests: SendRequest[]): Promise<SendResult[]> {
    const results: SendResult[] = [];
    for (let i = 0; i < requests.length; i += FCM_BATCH_SIZE) {
      results.push(
        ...(await this.sendChunk(requests.slice(i, i + FCM_BATCH_SIZE))),
      );
    }
    return results;
  }

  private async sendChunk(requests: SendRequest[]): Promise<SendResult[]> {
    // Checked before every batch (Rules #13): a flip stops the next batch.
    const batch = await this.loadBatch();
    const userIds = [...new Set(requests.map((r) => r.userId))];
    const [profiles, history, tokenRows] = await Promise.all([
      this.profiles.findByUsers(userIds),
      this.sendLog.recentByUsers(userIds, batch.now),
      this.tokens.findByUsers(userIds),
    ]);
    const profileOf = new Map(profiles.map((p) => [String(p.userId), p]));
    const tokensOf = new Map<string, string[]>();
    for (const t of tokenRows) {
      const key = String(t.userId);
      tokensOf.set(key, [...(tokensOf.get(key) ?? []), t.token]);
    }

    const capTests = new Map<
      string,
      Promise<{ variant: string; cap: number | null } | null>
    >();
    const capTestOf = (userId: string) => {
      let p = capTests.get(userId);
      if (!p) {
        p = this.capTest(userId);
        capTests.set(userId, p);
      }
      return p;
    };

    const results: SendResult[] = [];
    const logs: SendLog[] = [];
    const outgoing: {
      id: Types.ObjectId;
      msgs: FcmMessage[];
      req: SendRequest;
    }[] = [];

    for (const req of requests) {
      const item = findNt(req.nt);
      if (!item || !item.push) {
        this.logger.warn(`notif ${req.nt}: not a push type`);
        results.push(result(req, null, SendOutcome.FAILED, null));
        continue;
      }
      const variant = req.variant ?? null;
      const profile = profileOf.get(req.userId) ?? null;
      const zone = zoneOf(profile, NOTIF_FALLBACK_TZ);
      const copy = await this.render(req);
      const capExempt = isCapExempt(req.nt, variant);
      const band = priorityBand(req.nt, variant);
      const sendKey = `${req.userId}:${req.nt}:${req.triggerRef}`;
      const base: SendLog = {
        userId: new Types.ObjectId(req.userId),
        nt: req.nt,
        variant,
        category: item.category,
        campaignId: oid(req.campaignId),
        templateId: oid(req.templateId),
        triggerRef: req.triggerRef,
        sendKey,
        outcome: SendOutcome.SUPPRESSED,
        suppressReason: null,
        capExempt,
        priorityBand: band,
        isTest: req.isTest === true,
        title: copy?.title ?? null,
        body: copy?.body ?? null,
        tokens: 0,
        delivered: 0,
        errorCodes: [],
        attempts: 0,
        localMinute: null,
        deferredUntil: null,
        at: batch.now,
      };
      const suppress = (reason: SuppressReason) => {
        logs.push({ ...base, suppressReason: reason });
        results.push(result(req, null, SendOutcome.SUPPRESSED, reason));
      };

      if (!copy) {
        logs.push({
          ...base,
          outcome: SendOutcome.FAILED,
          errorCodes: ['missing_vars'],
        });
        results.push(result(req, null, SendOutcome.FAILED, null));
        continue;
      }

      if (!req.isTest) {
        if (
          !batch.killSwitch.global_enabled ||
          !batch.killSwitch.categories[item.category]
        ) {
          suppress(SuppressReason.KILL_SWITCH);
          continue;
        }
        // BF17: GH first (one 5 % group with the A/B global holdout).
        if (inNotifHoldout(req.userId, req.holdoutPercent)) {
          suppress(SuppressReason.HOLDOUT);
          continue;
        }
        const fatigued =
          profile?.fatigue === FatigueState.THROTTLED &&
          (!profile.fatigueUntil || profile.fatigueUntil > batch.now);
        if (fatigued && band >= 2) {
          // SG-16: P1/P2 suppressed for 14 days (Guardrails).
          suppress(SuppressReason.FATIGUE);
          continue;
        }
        // EX-036: the test arm may tighten the daily cap (never loosen it).
        // Exposure (every arm and the holdout) = the first local day with a
        // 2nd capped push the live caps would let through (Ashish M25 QC).
        const capTest = capExempt ? null : await capTestOf(req.userId);
        const policy = {
          now: batch.now,
          zone,
          nt: req.nt,
          triggerRef: req.triggerRef,
          daily: item.daily,
          capExempt,
          priorityBand: band,
          category: item.category,
          guardrails: batch.guardrails,
          history: history.get(req.userId) ?? [],
          fatigued,
          overlapWeek: batch.overlapWeek,
          ramadan: batch.ramadan,
        };
        if (capTest && capTestExposurePoint(policy)) {
          void this.exposures?.exposeOnce(
            req.userId,
            AB_NOTIF_CAP_EXP,
            capTest.variant,
          );
        }
        const decision = decide(
          capTest?.cap != null
            ? {
                ...policy,
                guardrails: {
                  ...batch.guardrails,
                  daily_cap: Math.min(batch.guardrails.daily_cap, capTest.cap),
                },
              }
            : policy,
        );
        if (decision.reason) {
          if (
            decision.deferUntil &&
            req.allowDefer !== false &&
            (!req.expiresAt ||
              decision.deferUntil.getTime() < Date.parse(req.expiresAt))
          ) {
            logs.push({
              ...base,
              outcome: SendOutcome.DEFERRED,
              suppressReason: decision.reason,
              deferredUntil: decision.deferUntil,
            });
            results.push(
              result(req, null, SendOutcome.DEFERRED, decision.reason),
            );
            await this.enqueue(
              req,
              decision.deferUntil.getTime() - batch.now.getTime(),
            );
          } else {
            suppress(
              decision.deferUntil && req.allowDefer !== false
                ? SuppressReason.EXPIRED
                : decision.reason,
            );
          }
          continue;
        }
        if (
          profile &&
          (!profile.pushEnabled || !profile.categories?.[item.category])
        ) {
          suppress(SuppressReason.OPT_OUT);
          continue;
        }
        base.localMinute = decision.localMinute;
      } else {
        base.localMinute = localClock(batch.now, zone).minutes;
      }

      const userTokens = tokensOf.get(req.userId) ?? [];
      if (userTokens.length === 0) {
        suppress(SuppressReason.NO_TOKEN);
        continue;
      }

      const id = await this.sendLog.claim({
        ...base,
        claimKey: req.isTest ? undefined : sendKey,
        outcome: SendOutcome.PENDING,
        tokens: userTokens.length,
      });
      if (!id) {
        suppress(SuppressReason.DEDUPE);
        continue;
      }
      const deeplink = deeplinkOf(req.deeplink ?? item.deeplink, req.vars);
      const data: Record<string, string> = {
        send_id: String(id),
        nt: req.nt,
        category: item.category,
        deeplink,
      };
      if (req.campaignId) data.campaign_id = req.campaignId;
      // The in-app card's button (Copy sheet CTA); a display string.
      if (copy.cta) data.cta = copy.cta;
      if (variant) data.variant = variant;
      outgoing.push({
        id,
        req,
        msgs: userTokens.map((token) => ({
          token,
          title: copy.title,
          body: copy.body,
          category: item.category,
          imageUrl: copy.imageUrl,
          data,
          collapseKey: `${req.nt}:${req.triggerRef}`.slice(0, 64),
        })),
      });
      this.emitInApp(req.userId, data, copy);
      results.push(result(req, String(id), SendOutcome.SENT, null));
    }

    await this.sendLog.insertMany(logs);
    await this.deliver(outgoing);
    return results;
  }

  /** FCM leg: `sendEach` in chunks of 500 messages. */
  private async deliver(
    outgoing: { id: Types.ObjectId; msgs: FcmMessage[] }[],
  ): Promise<void> {
    const flat = outgoing.flatMap((o) => o.msgs.map((m) => ({ id: o.id, m })));
    const perSend = new Map<
      string,
      { ok: number; codes: string[]; retry: FcmMessage[] }
    >();
    for (const o of outgoing)
      perSend.set(String(o.id), { ok: 0, codes: [], retry: [] });
    const dead: string[] = [];

    for (let i = 0; i < flat.length; i += FCM_BATCH_SIZE) {
      const chunk = flat.slice(i, i + FCM_BATCH_SIZE);
      let res: FcmResult[];
      try {
        res = await this.fcm.sendEach(chunk.map((c) => c.m));
      } catch (err) {
        this.logger.error(`FCM sendEach failed: ${String(err)}`);
        res = chunk.map(() => ({
          success: false,
          errorCode: 'app/network-error',
        }));
      }
      res.forEach((r, j) => {
        const { id, m } = chunk[j];
        const s = perSend.get(String(id))!;
        if (r.success) {
          s.ok += 1;
          return;
        }
        const code = r.errorCode ?? 'unknown';
        s.codes.push(code);
        if (DEAD_TOKEN_CODES.has(code)) dead.push(m.token);
        else if (TRANSIENT_CODES.has(code)) s.retry.push(m);
      });
    }

    if (dead.length) {
      await this.tokens.deleteTokens(dead);
      this.logger.log(`deleted ${dead.length} dead FCM token(s)`);
    }
    for (const [sendId, s] of perSend) {
      if (s.retry.length) {
        await this.scheduleRetry({
          sendId,
          attempt: 1,
          messages: s.retry,
          delivered: s.ok,
        });
      }
      await this.sendLog.finish(new Types.ObjectId(sendId), {
        outcome:
          s.ok > 0
            ? SendOutcome.SENT
            : s.retry.length
              ? SendOutcome.PENDING
              : SendOutcome.FAILED,
        delivered: s.ok,
        errorCodes: [...new Set(s.codes)],
        attempts: 1,
        releaseClaim: s.ok === 0 && s.retry.length === 0,
      });
    }
  }

  /** Retries transient failures with jittered back-off; dead-letters after 3 attempts. */
  private async retry(job: RetryJob): Promise<void> {
    const killSwitch = await this.config.get('notif');
    const row = await this.sendLog.findById(job.sendId);
    if (!row) return;
    if (!killSwitch.global_enabled || !killSwitch.categories[row.category]) {
      await this.sendLog.finish(row._id, {
        outcome: job.delivered > 0 ? SendOutcome.SENT : SendOutcome.SUPPRESSED,
        delivered: job.delivered,
        errorCodes: row.errorCodes,
        attempts: job.attempt,
        releaseClaim: job.delivered === 0,
      });
      return;
    }
    let res: FcmResult[];
    try {
      res = await this.fcm.sendEach(job.messages);
    } catch (err) {
      this.logger.error(`FCM retry failed: ${String(err)}`);
      res = job.messages.map(() => ({
        success: false,
        errorCode: 'app/network-error',
      }));
    }
    const again: FcmMessage[] = [];
    const dead: string[] = [];
    const codes = new Set(row.errorCodes);
    let delivered = job.delivered;
    res.forEach((r, i) => {
      if (r.success) {
        delivered += 1;
        return;
      }
      const code = r.errorCode ?? 'unknown';
      codes.add(code);
      if (DEAD_TOKEN_CODES.has(code)) dead.push(job.messages[i].token);
      else if (TRANSIENT_CODES.has(code)) again.push(job.messages[i]);
    });
    if (dead.length) await this.tokens.deleteTokens(dead);
    const attempt = job.attempt + 1;
    if (again.length && attempt < MAX_ATTEMPTS) {
      await this.scheduleRetry({
        sendId: job.sendId,
        attempt,
        messages: again,
        delivered,
      });
    } else if (again.length) {
      await this.queue.deadLetterAdd({
        sendId: job.sendId,
        nt: row.nt,
        codes: [...codes],
        failed: again.length,
      });
    }
    const pending = again.length > 0 && attempt < MAX_ATTEMPTS;
    await this.sendLog.finish(row._id, {
      outcome:
        delivered > 0
          ? SendOutcome.SENT
          : pending
            ? SendOutcome.PENDING
            : SendOutcome.FAILED,
      delivered,
      errorCodes: [...codes],
      attempts: attempt,
      releaseClaim: delivered === 0 && !pending,
    });
  }

  private async scheduleRetry(job: RetryJob): Promise<void> {
    // 2 s, 4 s … plus up to 1 s of jitter.
    const delay = 2 ** job.attempt * 1000 + Math.floor(Math.random() * 1000);
    await this.queue.add('retry', job, { delayMs: delay });
  }

  private async loadBatch(): Promise<Batch> {
    const now = this.clock.now();
    const [killSwitch, guardrails, windows, seasons] = await Promise.all([
      this.config.get('notif'),
      this.config.get('notif_guardrails'),
      this.config.get('calendar_windows'),
      this.config.get('season_calendar'),
    ]);
    return {
      now,
      killSwitch,
      guardrails,
      // SG-14: the server stores no country yet (inRamadan: empty geos = all).
      ramadan: inRamadan(windows, now),
      overlapWeek: this.seasonEndsThisWeek(seasons.seasons, now),
    };
  }

  /**
   * Cap 8 only when a drop week and the season end overlap (Rules #7).
   * Drops are weekly (Thursday, NT-010), so the season-end week is the
   * overlap week.
   */
  private seasonEndsThisWeek(
    seasons: Parameters<ClockService['seasonIndex']>[0],
    now: Date,
  ): boolean {
    const index = this.clock.seasonIndex(seasons, now);
    if (index < 1) return false;
    const { end } = this.clock.seasonBounds(index, seasons);
    const weekStart = this.clock.startOfWeek(now);
    const weekEnd = new Date(weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);
    return end > weekStart && end <= weekEnd;
  }

  /** Title/body in the Captain's language; null when a variable is left unfilled. */
  private async render(req: SendRequest): Promise<{
    title: string;
    body: string;
    cta: string | null;
    imageUrl: string | null;
  } | null> {
    let copy = req.copy;
    if (!copy) {
      const item = findNt(req.nt);
      const v = item ? ntVariant(item, req.variant) : null;
      if (!v) return null;
      copy = { en: { title: v.title, body: v.body, cta: v.cta } };
    }
    let text = copy.en;
    if (copy.ar && (await this.langOf(req.userId)) === Language.ARABIC) {
      text = copy.ar;
    }
    const vars: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.vars ?? {})) {
      vars[k] = String(v).slice(0, MAX_VAR_CHARS);
    }
    const title = fillVars(text.title, vars);
    const body = fillVars(text.body, vars);
    if (varsIn(title).length || varsIn(body).length) return null;
    return {
      title,
      body,
      cta: text.cta ?? null,
      imageUrl: copy.imageUrl ?? null,
    };
  }

  private async langOf(userId: string): Promise<Language> {
    try {
      return await this.gameSettings.getUserLang(userId);
    } catch {
      return Language.ENGLISH;
    }
  }

  /** Foreground presentation: an online Captain gets the card over the socket. */
  private emitInApp(
    userId: string,
    data: Record<string, string>,
    copy: { title: string; body: string },
  ): void {
    try {
      this.socket.emitToUser(userId, NOTIF_PUSH_EVENT, {
        ...data,
        title: copy.title,
        body: copy.body,
      });
    } catch (err) {
      this.logger.warn(`notif socket emit failed: ${String(err)}`);
    }
  }
}

function result(
  req: SendRequest,
  sendId: string | null,
  outcome: SendOutcome,
  reason: SuppressReason | null,
): SendResult {
  return { userId: req.userId, sendId, outcome, reason };
}

function oid(id: string | null | undefined): Types.ObjectId | null {
  return id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;
}

function jobIdOf(req: SendRequest): string {
  return `send-${req.userId}-${req.nt}-${req.triggerRef}`.replace(/:/g, '_');
}

/** `sultanx://` route with `{id}`-style variables filled. */
export function deeplinkOf(
  route: string,
  vars: Record<string, string | number> = {},
): string {
  const path = route.replace(/^sultanx:\/\//, '');
  return `sultanx://${fillVars(path, vars)}`;
}
