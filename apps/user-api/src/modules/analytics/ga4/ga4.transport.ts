import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ServerAnalyticsService } from '../server-analytics.service';
import {
  AnalyticsIdentityService,
  type AnalyticsIdentity,
} from '../analytics-identity.service';
import type { ServerAnalyticsEvent } from '../types/analytics-event.types';
import type { AnalyticsSinkConfig } from './ga4-config';
import { toGa4Event, type Ga4MapIssue } from './ga4-mappers';

export const ANALYTICS_SINK_CONFIG = Symbol('ANALYTICS_SINK_CONFIG');
export const GA4_HTTP = Symbol('GA4_HTTP');

/** POSTs one Measurement Protocol body; resolves with the HTTP status. */
export type Ga4Http = (
  url: string,
  body: string,
  timeoutMs: number,
) => Promise<{ status: number }>;

export const fetchGa4Http: Ga4Http = async (url, body, timeoutMs) => {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: res.status };
};

export const GA4_MP_URL = 'https://www.google-analytics.com/mp/collect';
/** Events per Measurement Protocol request (GA4 limit). */
export const GA4_BATCH = 25;
/** Queue bound: the oldest events are dropped (and counted) past this. */
export const GA4_QUEUE_MAX = 5_000;
export const GA4_MAX_ATTEMPTS = 3;
/** GA4 drops events older than 72 h; older queued events are not sent. */
export const GA4_MAX_AGE_MS = 72 * 3_600_000;
const FLUSH_EVERY_MS = 2_000;
/** Wait before retry n (1-based): 2 s, then 8 s. */
const RETRY_BACKOFF_MS = [2_000, 8_000];
const FLUSH_MAX_ITEMS = 500;
const HTTP_TIMEOUT_MS = 5_000;
const SUMMARY_EVERY_MS = 5 * 60_000;

type Record_ = ServerAnalyticsEvent & { at: string };
interface Queued {
  record: Record_;
  attempts: number;
  /** Retry backoff: not sent before this time (ms). */
  notBefore: number;
}

export interface Ga4Stats {
  queued: number;
  sent: number;
  /** Log only: the Captain had not sent an instance ID yet (Nischay Q9). */
  noInstanceId: number;
  /** Log only: no GA4 stream for the Captain's platform (iOS pair unset). */
  noStream: number;
  retried: number;
  /** Gave up after GA4_MAX_ATTEMPTS, or GA4 answered 4xx. */
  failed: number;
  /** Dropped because the queue was full. */
  droppedQueueFull: number;
  /** Not sent: older than 72 h. */
  expired: number;
  /** Params the mapper changed or dropped (see Ga4MapIssue). */
  mapIssues: number;
  /** Not sent: the account was deleted (Nischay Q4). */
  droppedPurged: number;
}

/** Deleted accounts remembered so late events are not queued (bounded). */
const PURGED_MAX = 10_000;

/**
 * M25 server → GA4 transport (Measurement Protocol, app streams). It
 * registers itself as one sink of the existing ServerAnalyticsService
 * (no second emitter). `emit()` only appends to a bounded in-memory queue;
 * a timer sends batches of ≤ 25 events per Captain in the background and
 * retries transient failures with backoff, so a request never waits on GA4.
 * With `ANALYTICS_SINK=log` (default) nothing is queued or sent: the
 * `[analytics]` log line is the only output. The API secret is never logged.
 */
@Injectable()
export class Ga4Transport implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Ga4Transport');
  private queue: Queued[] = [];
  private timer: NodeJS.Timeout | null = null;
  private flushing: Promise<void> | null = null;
  private lastSummaryAt = Date.now();
  private lastSummary = '';
  private readonly warnedIssues = new Set<string>();
  private readonly purged = new Set<string>();
  private readonly counters: Omit<Ga4Stats, 'queued'> = {
    sent: 0,
    noInstanceId: 0,
    noStream: 0,
    retried: 0,
    failed: 0,
    droppedQueueFull: 0,
    expired: 0,
    mapIssues: 0,
    droppedPurged: 0,
  };

  constructor(
    private readonly analytics: ServerAnalyticsService,
    private readonly identity: AnalyticsIdentityService,
    @Inject(ANALYTICS_SINK_CONFIG) private readonly cfg: AnalyticsSinkConfig,
    @Inject(GA4_HTTP) private readonly http: Ga4Http,
  ) {}

  get enabled(): boolean {
    return this.cfg.sink === 'ga4';
  }

  onModuleInit(): void {
    if (!this.enabled) {
      this.logger.log('ANALYTICS_SINK=log: events go to the server log only');
      return;
    }
    this.analytics.registerSink((record) => this.enqueue(record));
    this.timer = setInterval(() => void this.flush(), FLUSH_EVERY_MS);
    this.timer.unref?.();
    this.logger.log(
      `ANALYTICS_SINK=ga4: Measurement Protocol on (streams: ${Object.keys(
        this.cfg.streams,
      )
        .map((p) => (p === '0' ? 'android' : 'ios'))
        .join(', ')})`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.enabled && this.queue.length > 0) {
      await Promise.race([
        this.flush(),
        new Promise((r) => setTimeout(r, HTTP_TIMEOUT_MS).unref?.()),
      ]);
    }
  }

  stats(): Ga4Stats {
    return { queued: this.queue.length, ...this.counters };
  }

  /** Called by ServerAnalyticsService.emit (sync, never throws). */
  enqueue(record: Record_): void {
    if (!this.enabled) return;
    if (this.purged.has(record.userId)) {
      this.counters.droppedPurged++;
      return;
    }
    this.queue.push({ record, attempts: 0, notBefore: 0 });
    if (this.queue.length > GA4_QUEUE_MAX) {
      const over = this.queue.length - GA4_QUEUE_MAX;
      this.queue.splice(0, over);
      this.counters.droppedQueueFull += over;
    }
    if (this.queue.length >= GA4_BATCH) {
      setImmediate(() => void this.flush());
    }
  }

  /**
   * Account purge (Nischay Q4): drops this Captain's queued events and any
   * that arrive later in this process. A restart forgets the set; queued
   * events are lost on restart anyway (accepted, Q4).
   */
  dropUser(userId: string): number {
    if (this.purged.size >= PURGED_MAX) {
      const oldest = this.purged.values().next().value;
      if (oldest !== undefined) this.purged.delete(oldest);
    }
    this.purged.add(userId);
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => q.record.userId !== userId);
    const n = before - this.queue.length;
    this.counters.droppedPurged += n;
    return n;
  }

  /**
   * EV-025 (Ashish FINAL 2026-12-08): the crew events the account deletion
   * sent (source `account_deletion`) go to GA4 now, before `dropUser` drops
   * the rest of this Captain's queue and the instance ID is deleted. One try:
   * what GA4 does not take now goes with the rest. Never throws.
   */
  async sendDeletionEvents(userId: string): Promise<number> {
    if (!this.enabled || this.purged.has(userId)) return 0;
    // A send already running finishes first (its events are out of the queue).
    if (this.flushing) await this.flushing;
    const mine = this.queue.filter(
      (q) => q.record.userId === userId && isDeletionEvent(q.record),
    );
    if (mine.length === 0) return 0;
    this.queue = this.queue.filter((q) => !mine.includes(q));
    try {
      await this.sendUser(userId, mine);
    } catch (err) {
      this.logger.warn(`GA4 deletion events not sent: ${safeError(err)}`);
    }
    return mine.length;
  }

  /** Sends what is queued now (one run at a time). */
  flush(): Promise<void> {
    if (!this.flushing) {
      this.flushing = this.flushOnce().finally(() => {
        this.flushing = null;
      });
    }
    return this.flushing;
  }

  private async flushOnce(): Promise<void> {
    const now = Date.now();
    const items: Queued[] = [];
    const waiting: Queued[] = [];
    for (const q of this.queue) {
      if (items.length < FLUSH_MAX_ITEMS && q.notBefore <= now) items.push(q);
      else waiting.push(q);
    }
    this.queue = waiting;
    if (items.length === 0) return this.summary();
    const byUser = new Map<string, Queued[]>();
    for (const q of items) {
      const list = byUser.get(q.record.userId) ?? [];
      list.push(q);
      byUser.set(q.record.userId, list);
    }
    await Promise.all(
      [...byUser].map(([userId, list]) =>
        this.sendUser(userId, list).catch((err: unknown) => {
          this.requeue(list);
          this.logger.warn(`GA4 send failed: ${safeError(err)}`);
        }),
      ),
    );
    this.summary();
  }

  private async sendUser(userId: string, list: Queued[]): Promise<void> {
    const now = Date.now();
    const fresh = list.filter(
      (q) => now - Date.parse(q.record.at) <= GA4_MAX_AGE_MS,
    );
    this.counters.expired += list.length - fresh.length;
    if (fresh.length === 0) return;

    if (this.purged.has(userId)) {
      this.counters.droppedPurged += fresh.length;
      return;
    }
    const who = await this.identity.lookup(userId);
    if (!who) {
      this.counters.noInstanceId += fresh.length;
      return;
    }
    const stream = this.cfg.streams[who.platform];
    if (!stream) {
      this.counters.noStream += fresh.length;
      return;
    }
    const url = `${GA4_MP_URL}?firebase_app_id=${encodeURIComponent(
      stream.firebaseAppId,
    )}&api_secret=${encodeURIComponent(stream.apiSecret)}`;

    for (let i = 0; i < fresh.length; i += GA4_BATCH) {
      const chunk = fresh.slice(i, i + GA4_BATCH);
      const body = this.body(userId, who, chunk);
      if (!body) continue;
      let status: number;
      try {
        status = (await this.http(url, body, HTTP_TIMEOUT_MS)).status;
      } catch (err) {
        this.requeue(chunk);
        this.logger.warn(`GA4 request failed: ${safeError(err)}`);
        continue;
      }
      if (status >= 200 && status < 300) {
        this.counters.sent += chunk.length;
      } else if (status === 429 || status >= 500) {
        this.requeue(chunk);
        this.logger.warn(`GA4 answered ${status}; will retry`);
      } else {
        this.counters.failed += chunk.length;
        this.logger.warn(`GA4 answered ${status}; events dropped`);
      }
    }
  }

  /** The Measurement Protocol body for one Captain (null if nothing maps). */
  body(
    userId: string,
    who: Pick<
      AnalyticsIdentity,
      'appInstanceId' | 'uaSource' | 'abGroup' | 'isTestAccount'
    >,
    chunk: Queued[],
  ): string | null {
    const issues: Ga4MapIssue[] = [];
    const events = chunk
      .map((q) => {
        const ev = toGa4Event(q.record, issues);
        return ev
          ? {
              name: ev.name,
              params: ev.params,
              // UTC event time (raw stays UTC; dashboards declare GST).
              timestamp_micros: Date.parse(q.record.at) * 1000,
            }
          : null;
      })
      .filter((e) => e !== null);
    this.noteIssues(issues);
    if (events.length === 0) return null;
    return JSON.stringify({
      app_instance_id: who.appInstanceId,
      // Internal account id only (Analytics Rules #23: no credentials, no PII).
      user_id: userId,
      user_properties: {
        ...userProperties(who),
        ...eventUserProperties(chunk.map((q) => q.record)),
      },
      events,
    });
  }

  private requeue(list: Queued[]): void {
    const now = Date.now();
    const again = list
      .map((q) => ({
        ...q,
        attempts: q.attempts + 1,
        notBefore: now + (RETRY_BACKOFF_MS[q.attempts] ?? 8_000),
      }))
      .filter((q) => {
        if (q.attempts < GA4_MAX_ATTEMPTS) return true;
        this.counters.failed++;
        return false;
      });
    this.counters.retried += again.length;
    this.queue.push(...again);
  }

  private noteIssues(issues: Ga4MapIssue[]): void {
    this.counters.mapIssues += issues.length;
    for (const i of issues) {
      const key = `${i.event}.${i.param}.${i.kind}.${i.value ?? ''}`;
      if (this.warnedIssues.has(key) || this.warnedIssues.size > 500) continue;
      this.warnedIssues.add(key);
      this.logger.warn(
        `GA4 mapping: ${i.event}.${i.param} ${i.kind}${
          i.value !== undefined ? ` (${i.value})` : ''
        }`,
      );
    }
  }

  private summary(): void {
    if (Date.now() - this.lastSummaryAt < SUMMARY_EVERY_MS) return;
    this.lastSummaryAt = Date.now();
    const line = JSON.stringify(this.stats());
    if (line === this.lastSummary) return;
    this.lastSummary = line;
    this.logger.log(`[analytics] ga4 stats ${line}`);
  }
}

/**
 * User properties that events in the batch set (Analytics › User Properties):
 * `crew_member` with EV-025 `social_event`: true after crew_create /
 * crew_join, false after crew_leave / crew_kick / crew_disband (the last one
 * in the batch wins). The server sends these also when the Captain is offline,
 * so a kick while away updates it without waiting for the client.
 */
export function eventUserProperties(
  records: readonly ServerAnalyticsEvent[],
): Record<string, { value: string }> {
  const props: Record<string, { value: string }> = {};
  for (const r of records) {
    if (r.name !== 'social_event') continue;
    const member =
      r.params.action === 'crew_create' || r.params.action === 'crew_join';
    props.crew_member = { value: member ? 'true' : 'false' };
  }
  return props;
}

/** EV-025 crew event the account deletion run sent (kept past the purge). */
function isDeletionEvent(r: ServerAnalyticsEvent): boolean {
  return r.name === 'social_event' && r.params.source === 'account_deletion';
}

/** Error text without the request URL (it carries the API secret). */
function safeError(err: unknown): string {
  const e = err as { name?: string; code?: string; cause?: { code?: string } };
  return e?.cause?.code ?? e?.code ?? e?.name ?? 'error';
}

/**
 * GA4 user properties sent with every batch: `ua_source` (set once),
 * `ab_group` (EV-039 exposures) and `is_test_account` (Analytics #34: every
 * report filters test accounts out).
 */
export function userProperties(
  who: Pick<AnalyticsIdentity, 'uaSource' | 'abGroup' | 'isTestAccount'>,
): Record<string, { value: string }> {
  return {
    ...(who.uaSource ? { ua_source: { value: who.uaSource } } : {}),
    ...(who.abGroup ? { ab_group: { value: who.abGroup } } : {}),
    is_test_account: { value: who.isTestAccount ? 'true' : 'false' },
  };
}
