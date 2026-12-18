import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ulid } from '@/common/ids/ulid';
import { ClockService } from '@/modules/clock/clock.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import {
  MAINTENANCE_WARNING_S,
  type MaintenanceState,
  maintenanceStateAt,
} from '@/modules/config/app-status';
import {
  effectiveBannerLeadS,
  type MaintenanceConfig,
} from '@/modules/config/keys/maintenance.schema';
import type { ConfigActor } from '@/modules/config/types/config.types';
import { RedisService } from '@/modules/redis/redis.service';
import { SocketService } from '@/modules/socket/socket.service';
import type {
  EmergencyBody,
  ScheduleBody,
} from './dto/app-status-admin.schemas';
import {
  MAINTENANCE_STATUS_EVENT,
  type MaintenanceEvent,
  type MaintenanceStatusPayload,
} from './types/app-status.types';

/** Legacy event of the shipped client (`SocketManager.cs`). */
const LEGACY_STATUS_EVENT = 'undermaintainance:status';
/** Once-only marker per window event, kept well past any window. */
const EVENT_ONCE_TTL_MS = 14 * 86_400_000;

/**
 * Whole-game maintenance (MV-R1–R5, P8.2.5–6). Admin changes go through the
 * audited config path (`maintenance` key, T06); every change is pushed to all
 * clients on `maintenance:status`. Nothing here touches progress, currency or
 * history (MV-R4), and no running match is cut: new tickets stop from the
 * 5-minute warning (ModeGate 503, Training stays open), the current match
 * plays out (MV-R1).
 */
@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    private readonly redis: RedisService,
    @Inject(forwardRef(() => SocketService))
    private readonly socket: SocketService,
  ) {}

  async state(): Promise<{
    version: number;
    payload: MaintenanceConfig;
    state: MaintenanceState;
  }> {
    const active = await this.config.getActive('maintenance', { fresh: true });
    return {
      version: active.version,
      payload: active.payload,
      state: maintenanceStateAt(active.payload, this.clock.now()),
    };
  }

  /**
   * Plans a window. The banner and countdown start 1 hour before the start
   * (`banner_lead_s`, never above 3600: BF80), the warning at T−5 min.
   */
  async schedule(
    body: ScheduleBody,
    actor: ConfigActor,
  ): Promise<MaintenanceState> {
    const now = this.clock.now();
    if (Date.parse(body.start_at) <= now.getTime()) {
      throw new BadRequestException('start_at must be in the future');
    }

    const current = await this.config.get('maintenance');

    if (
      current.scheduled &&
      Date.parse(current.scheduled.start_at) <= now.getTime()
    ) {
      throw new ConflictException(
        'A scheduled window is running; end it first',
      );
    }

    const next: MaintenanceConfig = {
      ...current,
      banner_lead_s: effectiveBannerLeadS(
        body.banner_lead_s === undefined
          ? current.banner_lead_s
          : body.banner_lead_s,
      ),
      scheduled: {
        id: ulid(now),
        start_at: body.start_at,
        eta: body.eta ?? null,
        message: body.message,
      },
    };
    const state = await this.save(next, actor);
    if (state.phase === 'scheduled')
      await this.markOnce(state.id!, 'scheduled');
    this.broadcast('scheduled', state);
    return state;
  }

  /** Drops a window that has not started yet. */
  async cancelSchedule(actor: ConfigActor): Promise<MaintenanceState> {
    const now = this.clock.now();
    const current = await this.config.get('maintenance');
    if (!current.scheduled) {
      throw new ConflictException('No scheduled window');
    }
    if (Date.parse(current.scheduled.start_at) <= now.getTime()) {
      throw new ConflictException('The window has started; end it instead');
    }
    const state = await this.save({ ...current, scheduled: null }, actor);
    this.broadcast('cancelled', state);
    return state;
  }

  /** Immediate maintenance, no warning (MV-R2): APP-07, then APP-05. */
  async emergency(
    body: EmergencyBody,
    actor: ConfigActor,
  ): Promise<MaintenanceState> {
    const now = this.clock.now();
    const current = await this.config.get('maintenance');
    const next: MaintenanceConfig = {
      ...current,
      emergency: {
        id: current.emergency?.id ?? ulid(now),
        started_at: current.emergency?.started_at ?? now.toISOString(),
        eta: body.eta ?? null,
        message: body.message,
        category:
          body.category !== undefined
            ? body.category
            : (current.emergency?.category ?? null),
        // The first start keeps its starter; ETA / message edits do not change it.
        started_by: current.emergency
          ? current.emergency.started_by
          : (actor.actorId ?? null),
      },
    };
    const state = await this.save(next, actor);
    this.broadcast('emergency', state);
    this.broadcastLegacy(true, body.message.en);
    return state;
  }

  /** Ends the running maintenance (emergency first, else a started window). */
  async end(actor: ConfigActor): Promise<MaintenanceState> {
    const now = this.clock.now();
    const current = await this.config.get('maintenance');
    let next: MaintenanceConfig;
    if (current.emergency) {
      next = { ...current, emergency: null };
    } else if (
      current.scheduled &&
      Date.parse(current.scheduled.start_at) <= now.getTime()
    ) {
      next = { ...current, scheduled: null };
    } else {
      throw new ConflictException('No maintenance is running');
    }
    const ended = maintenanceStateAt(current, now);
    const state = await this.save(next, actor);
    this.broadcast('ended', { ...state, id: ended.id });
    if (state.phase !== 'active') this.broadcastLegacy(false, '');
    return state;
  }

  /**
   * Timer (job `app-status-task`): fires `scheduled` when the banner lead
   * time begins, `warning` at T−5 min and `started` at the start, once per
   * window across all replicas.
   */
  async tick(): Promise<MaintenanceEvent | null> {
    const state = maintenanceStateAt(
      await this.config.get('maintenance'),
      this.clock.now(),
    );
    if (state.kind !== 'scheduled' || !state.id) return null;
    const event: MaintenanceEvent | null =
      state.phase === 'scheduled'
        ? 'scheduled'
        : state.phase === 'warning'
          ? 'warning'
          : state.phase === 'active'
            ? 'started'
            : null;
    if (!event) return null;
    if (!(await this.markOnce(state.id, event))) return null;
    this.broadcast(event, state);
    return event;
  }

  /**
   * Pushes the state after the generic config API (T35) activated a
   * `maintenance` version, e.g. a rollback. The dedicated routes above push
   * their own events.
   */
  async pushActivated(): Promise<MaintenanceState> {
    const state = maintenanceStateAt(
      await this.config.get('maintenance'),
      this.clock.now(),
    );
    const event: MaintenanceEvent =
      state.kind === 'emergency'
        ? 'emergency'
        : state.kind === 'scheduled'
          ? 'scheduled'
          : 'ended';
    this.broadcast(event, state);
    if (state.kind === 'emergency') {
      this.broadcastLegacy(true, state.message?.en ?? '');
    } else if (state.phase !== 'active') {
      this.broadcastLegacy(false, '');
    }
    return state;
  }

  /** True the first time `event` is claimed for window `id` (all replicas). */
  private markOnce(id: string, event: MaintenanceEvent): Promise<boolean> {
    return this.redis.tryLock(
      `maintenance:event:${id}:${event}`,
      randomUUID(),
      EVENT_ONCE_TTL_MS,
    );
  }

  private async save(
    payload: MaintenanceConfig,
    actor: ConfigActor,
  ): Promise<MaintenanceState> {
    const draft = await this.config.createDraft('maintenance', payload, actor);
    await this.config.activate('maintenance', draft.version, actor);
    return maintenanceStateAt(draft.payload, this.clock.now());
  }

  private broadcast(event: MaintenanceEvent, state: MaintenanceState): void {
    const payload: MaintenanceStatusPayload = {
      event,
      phase: state.phase,
      kind: state.kind,
      id: state.id,
      start_at: state.start_at,
      eta: state.eta,
      message: state.message,
      warning_s: MAINTENANCE_WARNING_S,
      server_time: this.clock.now().toISOString(),
    };
    try {
      this.socket.broadcast(MAINTENANCE_STATUS_EVENT, payload);
    } catch (err) {
      this.logger.warn(`maintenance:status broadcast failed: ${String(err)}`);
    }
  }

  /**
   * The shipped client only knows `undermaintainance:status`. It gets the
   * emergency and the end; a scheduled start is not pushed to it, so its
   * running race is not cut (it sees maintenance at its next handshake).
   */
  private broadcastLegacy(underMaintenance: boolean, message: string): void {
    try {
      this.socket.broadcast(
        LEGACY_STATUS_EVENT,
        JSON.stringify({ updateRequired: false, underMaintenance, message }),
      );
    } catch (err) {
      this.logger.warn(`legacy maintenance broadcast failed: ${String(err)}`);
    }
  }
}
