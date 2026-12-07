import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { RemoteConfigService } from '../config/config.service';
import { ClockService } from '../clock/clock.service';
import { WalletService } from '../wallet/wallet.service';
import { WalletSource } from '../wallet/types/wallet.type';
import { RewardGrantService } from '../reward-grant/reward-grant.service';
import { RewardGrantKind } from '../reward-grant/schemas/reward-grant.schema';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { FIELD_BY_TYPE } from '../player-inventory/inventory.fields';
import { AssetType } from '../assetData/schemas/assetData.schema';
import type { PlayerAsset } from '../player-inventory/schema/player-inventory.schema';
import { BattlePassService } from '../battle-pass/battle-pass.service';
import { MissionEvaluatorService } from '../mission/mission-evaluator.service';
import {
  MissionMatchType,
  MissionMode,
  MissionTaskType,
  SR1_SECONDS_PER_TARGET,
} from '../mission/types/mission.type';
import { catalogItem } from '../catalog/catalog.data';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { pickText } from '../config/keys/localized-text';
import { riyadhDayKey, riyadhStartOfNextDay } from '../clock/clock.util';
import type {
  EventMissionDef,
  LiveEventDef,
  LiveEventsConfig,
} from '../config/keys/live-events.schema';
import type { SeasonDef } from '../config/keys/season-calendar.schema';
import {
  boostMultiplierAt,
  calendarReady,
  calendarRewards,
  calendarStates,
  claimableDay,
  eventDay,
  eventPhase,
  eventSetPrice,
  scheduledEvents,
  seasonBoundaryIssue,
} from './live-events.rules';
import {
  LiveEventStateRepository,
  type LiveEventStateRow,
} from './repositories/live-event-state.repository';
import {
  LIVE_EVENT_PURCHASE,
  eventSetSku,
  liveEventsDevGrantEnabled,
  type LiveEventPurchasePort,
} from './live-events-purchase.port';
import type {
  CalendarClaimResult,
  EventMissionChange,
  LiveEventDetailView,
  LiveEventItemView,
  LiveEventMissionView,
  LiveEventSetView,
  LiveEventSummary,
  LiveEventsListView,
} from './types/live-events.types';
import type { LiveEventMissionProgress } from './schemas/live-event-state.schema';

/** Settled-match inputs the event missions need (same rules as the season missions). */
export type EventMatchInput = {
  userId: string;
  /** Mission mode of the match; null = no mission credit (Custom Room …). */
  mode: MissionMode | null;
  position: number;
  finished: boolean;
  isDraw: boolean;
  isTop2: boolean;
  playSeconds: number;
  driftScore: number;
  topSpeed: number;
  highestSingleDriftScore: number;
  at: Date;
};

export const calendarGrantKey = (
  eventId: string,
  userId: string,
  day: number,
) => `live_event:${eventId}:calendar:${day}:${userId}`;
export const missionGrantKey = (eventId: string, userId: string, id: string) =>
  `live_event:${eventId}:mission:${id}:${userId}`;

const MODE_OF: Record<EventMissionDef['mode'], MissionMode | null> = {
  any: null,
  drift_duel: MissionMode.DRIFT_DUEL,
  elimination: MissionMode.ELIMINATION,
  drift_club: MissionMode.DRIFT_CLUB,
  training: MissionMode.TRAINING,
};

/** Progress units: SR1 targets are minutes, progress is seconds (Mission Machine #1). */
const unitsOf = (m: EventMissionDef) =>
  m.task === 'SR1' ? m.target * SR1_SECONDS_PER_TARGET : m.target;

/**
 * M24 Live Events runtime (Live Events; Lobby Config; Discount Engine
 * Bundles). Events are live-ops config (`live_events`), never code.
 */
export const LIVE_EVENT_SEASON_BOUNDARY = 'LIVE_EVENT_SEASON_BOUNDARY';

@Injectable()
export class LiveEventsService implements OnModuleInit {
  private readonly logger = new Logger(LiveEventsService.name);
  private readonly warned = new Set<string>();

  constructor(
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    private readonly repo: LiveEventStateRepository,
    private readonly wallet: WalletService,
    private readonly grants: RewardGrantService,
    private readonly analytics: ServerAnalyticsService,
    private readonly providers: UserAuthProviderService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly inventory: PlayerInventoryService,
    @Inject(forwardRef(() => BattlePassService))
    private readonly battlePass: BattlePassService,
    @Inject(forwardRef(() => MissionEvaluatorService))
    private readonly missions: MissionEvaluatorService,
    @Inject(LIVE_EVENT_PURCHASE)
    private readonly purchase: LiveEventPurchasePort,
  ) {}

  /**
   * Live Events #1 is server-enforced (M26, Maulik §65 M7): a `live_events`
   * draft, validate or activation whose new or moved window crosses a season
   * reset gets 409 with the boundary date. The ADM-10a panel check is a hint.
   */
  onModuleInit(): void {
    this.config.registerGuard('live_events', async (next, current) => {
      const issue = seasonBoundaryIssue(next, current, await this.seasons());
      if (issue) {
        throw new ConflictException({
          code: LIVE_EVENT_SEASON_BOUNDARY,
          ...issue,
        });
      }
    });
  }

  /**
   * Server time for events. Outside production `LIVE_EVENTS_DEV_NOW` (ISO
   * instant) moves only the events clock, for local Play Mode.
   */
  now(): Date {
    const dev = process.env.LIVE_EVENTS_DEV_NOW;
    if (dev && process.env.NODE_ENV !== 'production') {
      const at = new Date(dev);
      if (!Number.isNaN(at.getTime())) return at;
    }
    return this.clock.now();
  }

  events(): Promise<LiveEventsConfig> {
    return this.config.get('live_events');
  }

  private async seasons(): Promise<readonly SeasonDef[]> {
    return (await this.config.get('season_calendar')).seasons;
  }

  /** Enabled, not ended, inside one season (Live Events #1); crossing events are logged once. */
  async scheduled(at: Date): Promise<LiveEventDef[]> {
    const [raw, seasons, bundles] = await Promise.all([
      this.events(),
      this.seasons(),
      this.bundlesOn(),
    ]);
    // Both switches on, or no Event Set (`store_offer`) event is offered (§34 #3).
    const cfg = {
      ...raw,
      event_sets_enabled: raw.event_sets_enabled && bundles,
    };
    const list = scheduledEvents(cfg, at, seasons);
    for (const e of cfg.events) {
      if (e.enabled && !list.includes(e) && eventPhase(e, at) !== 'ended') {
        const why =
          e.template === 'store_offer' && !cfg.event_sets_enabled
            ? null
            : 'crosses a season boundary (Live Events #1)';
        if (why && !this.warned.has(e.id)) {
          this.warned.add(e.id);
          this.logger.warn(`LIVE_EVENT_NOT_SCHEDULED id=${e.id}: ${why}`);
        }
      }
    }
    return list;
  }

  /**
   * LXP multiplier of a live LXP Boost weekend (2×), or null. Read by the G01
   * match settle; never fails the settle (an error reads as no boost).
   */
  async lxpMultiplierAt(at: Date): Promise<number | null> {
    try {
      return boostMultiplierAt(await this.scheduled(at), at);
    } catch (error) {
      this.logger.error(`LIVE_EVENT_BOOST_READ_FAILED ${String(error)}`);
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Views (LIV-01 / 02 / 04 / 05, PRG-12e)
  // ---------------------------------------------------------------------------

  async list(userId: string): Promise<LiveEventsListView> {
    const at = this.now();
    const events = await this.scheduled(at);
    const states = await this.repo.findMany(
      userId,
      events.map((e) => e.id),
    );
    const byId = new Map(states.map((s) => [s.eventId, s]));
    const boost = events.find(
      (e) => e.template === 'lxp_boost' && eventPhase(e, at) === 'live',
    );
    return {
      server_now: at.toISOString(),
      events: events.map((e) => this.summary(e, byId.get(e.id) ?? null, at)),
      lxp_boost: {
        live: Boolean(boost),
        multiplier: boostMultiplierAt(events, at),
        ends_at: boost?.ends_at ?? null,
      },
    };
  }

  async detail(userId: string, eventId: string): Promise<LiveEventDetailView> {
    const at = this.now();
    const e = await this.find(eventId, at);
    const state = await this.repo.find(userId, eventId);
    return this.detailOf(userId, e, state, at);
  }

  private async find(eventId: string, at: Date): Promise<LiveEventDef> {
    const e = (await this.scheduled(at)).find((x) => x.id === eventId);
    if (!e) {
      throw new NotFoundException({
        code: 'event_not_found',
        message: 'This event is not on',
      });
    }
    return e;
  }

  private summary(
    e: LiveEventDef,
    state: LiveEventStateRow | null,
    at: Date,
  ): LiveEventSummary {
    const phase = eventPhase(e, at) === 'live' ? 'live' : 'upcoming';
    const open = phase === 'live' && calendarReady(e);
    return {
      id: e.id,
      template: e.template,
      name: pickText(e.name, Language.ENGLISH),
      theme: e.theme,
      phase,
      starts_at: e.starts_at,
      ends_at: e.ends_at,
      calendar_claimable:
        e.template === 'cultural' &&
        claimableDay(state?.calendar ?? [], eventDay(e.starts_at, at), open) !==
          null,
      missions_done: e.missions.filter((m) =>
        state?.missions.some((p) => p.id === m.id && p.completedAt),
      ).length,
      missions_total: e.missions.length,
    };
  }

  private async detailOf(
    userId: string,
    e: LiveEventDef,
    state: LiveEventStateRow | null,
    at: Date,
  ): Promise<LiveEventDetailView> {
    const summary = this.summary(e, state, at);
    const today = eventDay(e.starts_at, at);
    const open = summary.phase === 'live' && calendarReady(e);
    const claims = state?.calendar ?? [];
    const calendar =
      e.template === 'cultural'
        ? {
            ready: calendarReady(e),
            claimable_day: claimableDay(claims, today, open),
            today,
            next_day_at: riyadhStartOfNextDay(at).toISOString(),
            days: calendarRewards(e).map((d, i) => ({
              day: d.day,
              rc: d.rc,
              item: itemView(d.item),
              state: calendarStates(claims, today, open)[i],
            })),
          }
        : null;
    const missions: LiveEventMissionView[] = e.missions.map((m) => {
      const p = state?.missions.find((x) => x.id === m.id);
      return {
        id: m.id,
        task: m.task,
        mode: m.mode,
        target: unitsOf(m),
        count: Math.min(p?.count ?? 0, unitsOf(m)),
        text: pickText(m.text, Language.ENGLISH),
        bpxp: m.bpxp,
        item: itemView(m.item),
        completed: Boolean(p?.completedAt),
      };
    });
    const set =
      e.set && (await this.setsOn())
        ? await this.setView(userId, e, state)
        : null;
    return {
      ...summary,
      server_now: at.toISOString(),
      calendar,
      missions,
      set,
    };
  }

  private async setView(
    userId: string,
    e: LiveEventDef,
    state: LiveEventStateRow | null,
  ): Promise<LiveEventSetView | null> {
    const set = e.set!;
    const items = set.items.map((code) => ({ code, item: catalogItem(code) }));
    const unpriced = items.filter((i) => !i.item?.priceRg);
    if (unpriced.length > 0) {
      // Discount Engine #18: RG prices only; an item with no RG price cannot be in a set.
      this.logger.warn(
        `LIVE_EVENT_SET_UNPRICED event=${e.id} items=${unpriced.map((i) => i.code).join(',')}`,
      );
      return null;
    }
    const owned = await this.ownedCodes(userId, set.items);
    const price = eventSetPrice(
      items.map((i) => ({
        code: i.code,
        priceRg: i.item!.priceRg!,
        owned: owned.has(i.code),
      })),
      set.depth_pct,
    );
    const [linked, rg, bought] = await Promise.all([
      this.accountLinked(userId),
      this.rgBalance(userId),
      state?.set
        ? Promise.resolve(true)
        : this.purchase.ordered(userId, eventSetSku(e.id, set.bundle_id)),
    ]);
    return {
      bundle_id: set.bundle_id,
      items: items.map((i) => ({
        ...itemView(i.code)!,
        owned: owned.has(i.code),
        list_rg: i.item!.priceRg!,
      })),
      price,
      bought,
      // §34 #1: until Build_Plan §6 #16 prices a partly owned set, it shows disabled.
      partly_owned: owned.size > 0 && !price.hidden,
      account_linked: linked,
      rg_balance: rg,
    };
  }

  // ---------------------------------------------------------------------------
  // Login calendar (LIV-02): one claim per Riyadh day per event
  // ---------------------------------------------------------------------------

  async claimCalendar(
    userId: string,
    eventId: string,
  ): Promise<CalendarClaimResult> {
    const at = this.now();
    const e = await this.find(eventId, at);
    if (e.template !== 'cultural') {
      throw new BadRequestException({
        code: 'no_calendar',
        message: 'This event has no login calendar',
      });
    }
    if (eventPhase(e, at) !== 'live') {
      throw new ConflictException({
        code: 'event_not_live',
        message: 'This event has not started',
      });
    }
    if (!calendarReady(e)) {
      throw new ConflictException({
        code: 'calendar_not_ready',
        message: 'The login rewards are not ready yet',
      });
    }
    const todayKey = riyadhDayKey(at);
    const state = await this.repo.ensure(userId, eventId);
    const day = claimableDay(state.calendar, eventDay(e.starts_at, at), true);
    if (day === null) {
      // A second claim the same day (or after Day 7) is a no-op.
      return {
        claimed: false,
        day: null,
        rc: 0,
        item: null,
        event: await this.detailOf(userId, e, state, at),
      };
    }
    const grantKey = calendarGrantKey(eventId, userId, day);
    const won = await this.repo.pushClaim(userId, eventId, {
      day,
      dayKey: todayKey,
      grantKey,
      at,
    });
    if (!won) {
      // A parallel claim took today's day: no-op.
      return {
        claimed: false,
        day: null,
        rc: 0,
        item: null,
        event: await this.detail(userId, eventId),
      };
    }
    const reward = calendarRewards(e)[day - 1];
    const paid = await this.grants.grant({
      userId,
      kind: RewardGrantKind.LIVE_EVENT,
      grantKey,
      rc: reward.rc
        ? {
            base: reward.rc,
            source: WalletSource.LIVE_EVENT,
            referenceType: 'live_event_calendar',
          }
        : null,
      item: reward.item ? { itemCode: reward.item } : null,
      meta: { event_id: eventId, day },
    });
    const rc = paid.rc?.granted ?? 0;
    this.emit(userId, 'calendar_claim', e, { day_index: day, rc });
    return {
      claimed: true,
      day,
      rc,
      item: itemView(reward.item),
      event: await this.detail(userId, eventId),
    };
  }

  // ---------------------------------------------------------------------------
  // Event missions (LIV-03 / PRG-12e): progress from the G01 match settle
  // ---------------------------------------------------------------------------

  /**
   * Applies a settled match to every live event mission (Mission Machine task
   * rules, via the season evaluator's `applyTaskProgress`). A completed
   * mission pays its BPXP to the active Battle Pass and its item, once.
   * Never throws: event missions must not fail a match settle.
   */
  async applyMatch(input: EventMatchInput): Promise<EventMissionChange[]> {
    if (!input.mode) return [];
    try {
      const events = (await this.scheduled(input.at)).filter(
        (e) =>
          e.template === 'event_missions' && eventPhase(e, input.at) === 'live',
      );
      const changes: EventMissionChange[] = [];
      for (const e of events) {
        changes.push(...(await this.applyToEvent(e, input)));
      }
      return changes;
    } catch (error) {
      this.logger.error(
        `LIVE_EVENT_MISSIONS_FAILED user=${input.userId} ${String(error)}`,
      );
      return [];
    }
  }

  private async applyToEvent(
    e: LiveEventDef,
    input: EventMatchInput,
  ): Promise<EventMissionChange[]> {
    const state = await this.repo.ensure(input.userId, e.id);
    const isWin = input.finished && input.position === 1 && !input.isDraw;
    const progress = new Map(state.missions.map((p) => [p.id, p]));
    const next: LiveEventMissionProgress[] = [];
    const changes: EventMissionChange[] = [];
    const done: EventMissionDef[] = [];
    for (const m of e.missions) {
      const p: LiveEventMissionProgress = progress.get(m.id) ?? {
        id: m.id,
        count: 0,
        stateCount: 0,
        completedAt: null,
        bpxp: null,
      };
      next.push(p);
      const wanted = MODE_OF[m.mode];
      if (p.completedAt || (wanted && wanted !== input.mode)) continue;
      if (
        (m.task === 'SR5' || m.task === 'SR6') &&
        input.mode === MissionMode.TRAINING
      ) {
        continue;
      }
      const target = unitsOf(m);
      const after = this.missions.applyTaskProgress({
        mission: {
          taskType: m.task as MissionTaskType,
          matchType:
            m.match_type === 'single_match'
              ? MissionMatchType.SINGLE_MATCH
              : MissionMatchType.CUMULATIVE,
          target,
        },
        count: p.count,
        stateCount: p.stateCount,
        isWin,
        isDraw: input.isDraw,
        mode: input.mode!,
        isTop2: input.isTop2,
        playSeconds: input.playSeconds,
        driftScore: input.driftScore,
        topSpeed: input.topSpeed,
        highestSingleDriftScore: input.highestSingleDriftScore,
      });
      if (after.count === p.count && after.stateCount === p.stateCount) {
        continue;
      }
      const completed = after.count >= target;
      changes.push({
        event_id: e.id,
        mission_id: m.id,
        task: m.task,
        text: pickText(m.text, Language.ENGLISH),
        before: p.count,
        after: Math.min(after.count, target),
        target,
        completed,
        bpxp: null,
        item: completed ? m.item : null,
      });
      p.count = after.count;
      p.stateCount = after.stateCount;
      if (completed) done.push(m);
    }
    if (changes.length === 0) return [];
    await this.repo.setMissions(input.userId, e.id, next);
    for (const m of done) {
      const bpxp = await this.completeMission(input.userId, e, m, input.at);
      const change = changes.find((c) => c.mission_id === m.id);
      if (change) change.bpxp = bpxp;
    }
    return changes;
  }

  /** Pays a completed event mission once: BPXP on the active pass + its item. */
  private async completeMission(
    userId: string,
    e: LiveEventDef,
    m: EventMissionDef,
    at: Date,
  ): Promise<number | null> {
    const first = await this.repo.completeMission(userId, e.id, m.id, at);
    if (!first) return null;
    let bpxp: number | null = null;
    if (m.bpxp > 0) {
      const res = await this.battlePass.grantForEventMission(
        userId,
        e.id,
        m.id,
        m.bpxp,
      );
      bpxp = res?.bpxp ?? null;
      await this.repo.setMissionBpxp(userId, e.id, m.id, bpxp);
    }
    if (m.item) {
      await this.grants.grant({
        userId,
        kind: RewardGrantKind.LIVE_EVENT,
        grantKey: missionGrantKey(e.id, userId, m.id),
        item: { itemCode: m.item },
        meta: { event_id: e.id, mission_id: m.id },
      });
    }
    this.analytics.emit({
      name: 'mission_event',
      userId,
      params: {
        action: 'completed',
        mission_id: `${e.id}:${m.id}`,
        cadence: 'event',
        difficulty: null,
        rc: 0,
      },
    });
    this.emit(userId, 'mission_complete', e, { mission_id: m.id });
    return bpxp;
  }

  // ---------------------------------------------------------------------------
  // Event Set (LIV-05): M17 purchase seam + dev-only grant
  // ---------------------------------------------------------------------------

  async buySet(userId: string, eventId: string, idempotencyKey: string) {
    // A retry of a buy that went through answers with the same success (no 2nd charge).
    if ((await this.repo.find(userId, eventId))?.set?.key === idempotencyKey) {
      return this.detail(userId, eventId);
    }
    const at = this.now();
    const { e, price, was, missing } = await this.setForSale(
      userId,
      eventId,
      at,
    );
    if (!(await this.accountLinked(userId))) {
      throw new ForbiddenException({
        code: 'guest_must_link',
        message: 'Link your account to buy',
      });
    }
    // RG balance: M17 `spend` is the authority (§34 #4); `rg_balance` is display only.
    const set = e.set!;
    // `applySet` updates the Captain's event row, so it must exist first.
    await this.repo.ensure(userId, eventId);
    const res = await this.purchase.spend(
      {
        userId,
        eventId,
        bundleId: set.bundle_id,
        items: missing,
        rg: price,
        listRg: was,
        at,
        sku: eventSetSku(eventId, set.bundle_id),
        idempotencyKey,
      },
      async (session) => {
        const first = await this.repo.applySet(
          userId,
          eventId,
          {
            bundleId: set.bundle_id,
            rg: price,
            items: missing,
            via: 'm17',
            key: idempotencyKey,
            orderId: null,
            at,
          },
          session,
        );
        // A parallel buy with another key won: roll this one back (no charge).
        if (!first) throw this.setOwned();
      },
    );
    await this.repo.setOrderId(userId, eventId, idempotencyKey, res.orderId);
    if (res.created) {
      this.emit(userId, 'set_buy', e, {
        rg_spent: price,
        order_id: res.orderId,
      });
    }
    return this.detail(userId, eventId);
  }

  /**
   * Dev-only (tests, local Play Mode; off in production): the Event Set's
   * missing items without an RG debit, recorded as bought.
   */
  async devGrantSet(userId: string, eventId: string) {
    if (!liveEventsDevGrantEnabled()) throw new NotFoundException();
    const at = this.now();
    const { e, price, missing } = await this.setForSale(userId, eventId, at);
    const set = e.set!;
    const key = `dev:${eventId}:${userId}:${at.getTime()}`;
    await this.repo.ensure(userId, eventId);
    const first = await this.repo.applySet(userId, eventId, {
      bundleId: set.bundle_id,
      rg: price,
      items: missing,
      via: 'dev_grant',
      key,
      orderId: null,
      at,
    });
    if (first) {
      for (const code of missing) {
        await this.grants.grant({
          userId,
          kind: RewardGrantKind.LIVE_EVENT,
          grantKey: `live_event:${eventId}:set:${code}:${userId}`,
          item: { itemCode: code },
          meta: {
            event_id: eventId,
            bundle_id: set.bundle_id,
            via: 'dev_grant',
          },
        });
      }
    }
    return this.detail(userId, eventId);
  }

  private async setForSale(userId: string, eventId: string, at: Date) {
    const e = await this.find(eventId, at);
    if (e.set && !(await this.setsOn())) {
      // Discount Engine #5 / DSC-004: Bundles paused (M17's code + status for the same refusal).
      throw new ForbiddenException({
        code: 'BUNDLES_PAUSED',
        message: 'Event Sets are paused',
      });
    }
    const state = await this.repo.find(userId, eventId);
    const view = e.set ? await this.setView(userId, e, state) : null;
    if (!view || eventPhase(e, at) !== 'live') {
      throw new ConflictException({
        code: 'set_unavailable',
        message: 'This set is not on sale',
      });
    }
    if (view.bought || view.price.hidden) {
      // Discount Engine #19: hidden when everything (or all but one) is owned.
      throw this.setOwned();
    }
    if (view.partly_owned) {
      // §34 #1: M17 grants abort on an owned item and the partly owned price
      // is open (Build_Plan §6 #16), so it is not sold until that is decided.
      this.logger.warn(
        `LIVE_EVENT_SET_PARTLY_OWNED event=${eventId} user=${userId}`,
      );
      throw new ConflictException({
        code: 'set_partly_owned',
        message: 'You own part of this set',
      });
    }
    return {
      e,
      price: view.price.price_rg,
      was: view.price.was_rg,
      missing: view.items.filter((i) => !i.owned).map((i) => i.code),
    };
  }

  private setOwned() {
    return new ConflictException({
      code: 'set_unavailable',
      message: 'You already own this set',
    });
  }

  /**
   * Bundles switch (Discount Engine #5, DSC-004: paused at launch): Event Sets
   * show and sell only while M17's `store.bundles_enabled` (Maulik §34 #3) and
   * M24's `live_events.event_sets_enabled` are both on (open question: one
   * switch or both).
   */
  private async setsOn(): Promise<boolean> {
    const [events, bundles] = await Promise.all([
      this.events(),
      this.bundlesOn(),
    ]);
    return events.event_sets_enabled && bundles;
  }

  /** M17 `store.bundles_enabled` (the same read as the store pipeline's refusal). */
  async bundlesOn(): Promise<boolean> {
    return (await this.config.get('store')).bundles_enabled === true;
  }

  // ---------------------------------------------------------------------------
  // helpers
  // ---------------------------------------------------------------------------

  private async ownedCodes(
    userId: string,
    codes: readonly string[],
  ): Promise<Set<string>> {
    const owned = new Set<string>();
    let doc: Record<string, PlayerAsset[] | undefined> & {
      stickerCodes?: string[];
    };
    try {
      doc = (await this.inventory.findByUserIdMongoDoc(
        userId,
      )) as unknown as typeof doc;
    } catch {
      return owned;
    }
    for (const code of codes) {
      const item = catalogItem(code);
      if (!item?.type || item.assetId === null) continue;
      if (item.type === AssetType.STICKER) {
        if (doc?.stickerCodes?.includes(code)) owned.add(code);
        continue;
      }
      const field = FIELD_BY_TYPE.get(item.type);
      if (
        field &&
        (doc?.[field.own] ?? []).some((a) => a.assetId === item.assetId)
      ) {
        owned.add(code);
      }
    }
    return owned;
  }

  private async accountLinked(userId: string): Promise<boolean> {
    const docs = await this.providers.findActiveByUserId(userId, {
      authType: 1,
    });
    return docs.some((p) => p.authType !== AuthType.GUEST);
  }

  private async rgBalance(userId: string): Promise<number> {
    try {
      return (await this.wallet.getBalances(userId)).data.totalRg ?? 0;
    } catch {
      return 0;
    }
  }

  /** Live Events participation (Analytics: name and params are an open item, X.4.9). */
  private emit(
    userId: string,
    action: 'calendar_claim' | 'mission_complete' | 'set_buy',
    e: LiveEventDef,
    extra: Record<string, string | number>,
  ) {
    this.analytics.emit({
      name: 'live_event',
      userId,
      params: { action, event_id: e.id, template: e.template, ...extra },
    });
  }

  /** SET-14 data export hook (Legal Rule 2). */
  exportRows(userId: string): Promise<unknown[]> {
    return this.repo.findForExport(userId);
  }

  deleteByUserId(userId: string) {
    return this.repo.deleteByUserId(userId);
  }
}

function itemView(code: string | null): LiveEventItemView | null {
  if (!code) return null;
  const item = catalogItem(code);
  return {
    code,
    name: item?.name ?? code,
    rarity: item?.rarity ?? null,
    asset_type: item?.type ?? null,
    asset_id: item?.assetId ?? null,
  };
}
