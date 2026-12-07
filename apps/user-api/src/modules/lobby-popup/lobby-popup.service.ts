import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { NotifSchedulerService } from '@/modules/notif/notif-scheduler.service';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { RemoteConfigService } from '@/modules/config/config.service';
import { ClockService } from '@/modules/clock/clock.service';
import { UserService } from '@/modules/user/user.service';
import { popupView } from '@/modules/config/client-config-view.service';
import {
  byPopupPriority,
  COOLDOWN_TARGET_KINDS,
  OFFER_POPUP_MIN_MATCHES,
  OFFER_TARGET_KINDS,
  popupFitsClient,
  popupLive,
  type PopupItem,
  type PopupPlatform,
  type PopupsConfig,
} from '@/modules/config/keys/popups.schema';
import type { SeasonDef } from '@/modules/config/keys/season-calendar.schema';
import {
  LobbyPopupStateRepository,
  type PopupStateRow,
} from './repositories/lobby-popup-state.repository';
import type {
  LobbyPopupsView,
  PopupBlock,
  PopupShownView,
} from './types/lobby-popup.types';

const HOUR_MS = 3_600_000;

/**
 * Why `item` cannot show to this Captain now, or null when it can. Live,
 * platform and build are checked by the caller.
 * - Offer and drop popups wait for Match 15 (Onboarding R4).
 * - Ashish rows 14 + 16 (Maulik §104): one global cooldown (default 24 h)
 *   after any popup shown to this Captain holds every popup (offer, drop,
 *   event, screen); Battle Pass popups are exempt. The per-popup `cooldown_h` is
 *   ignored.
 * - The optional per-day / per-window caps of each popup (ADM-07, §102 #2).
 */
export function popupBlock(
  item: PopupItem,
  state: PopupStateRow | undefined,
  ctx: {
    now: Date;
    dayKey: string;
    completedMatches: number;
    /** Global cooldown in hours (`popups.cooldown_h`). */
    cooldownH?: number;
    /** Last time any cooldown popup (all but Battle Pass) was shown. */
    lastCooldownShownAt?: Date | null;
  },
): PopupBlock | null {
  if (
    OFFER_TARGET_KINDS.has(item.target.kind) &&
    ctx.completedMatches < OFFER_POPUP_MIN_MATCHES
  ) {
    return 'matches';
  }
  if (
    COOLDOWN_TARGET_KINDS.has(item.target.kind) &&
    ctx.lastCooldownShownAt &&
    ctx.lastCooldownShownAt.getTime() + (ctx.cooldownH ?? 0) * HOUR_MS >
      ctx.now.getTime()
  ) {
    return 'cooldown';
  }
  if (!state) return null;
  if (
    item.per_day !== null &&
    state.dayKey === ctx.dayKey &&
    state.dayCount >= item.per_day
  ) {
    return 'per_day';
  }
  if (
    item.per_window !== null &&
    state.windowFrom.getTime() === Date.parse(item.window.from) &&
    state.windowCount >= item.per_window
  ) {
    return 'per_window';
  }
  return null;
}

/**
 * Rows 14 + 16: the last popup (any but Battle Pass) shown to this Captain. A row whose
 * popup is no longer in the config counts too (its kind is unknown).
 */
export function lastCooldownShown(
  rows: readonly PopupStateRow[],
  items: readonly PopupItem[],
): Date | null {
  const kind = new Map(items.map((i) => [i.id, i.target.kind]));
  let last: Date | null = null;
  for (const row of rows) {
    const k = kind.get(row.popupId);
    if (k !== undefined && !COOLDOWN_TARGET_KINDS.has(k)) continue;
    if (!last || row.lastShownAt > last) last = row.lastShownAt;
  }
  return last;
}

/** Same season number at the window's start and its last instant. */
export function windowInOneSeason(
  item: PopupItem,
  seasons: readonly SeasonDef[],
  seasonIndex: (seasons: readonly SeasonDef[], at: Date) => number,
): boolean {
  const from = new Date(item.window.from);
  const last = new Date(Date.parse(item.window.to) - 1);
  return seasonIndex(seasons, from) === seasonIndex(seasons, last);
}

/**
 * Lobby surfacing popups per Captain (LOB-01i, M05): which live popups this
 * Captain may see now, and the impression record behind the cooldown and
 * caps. The per-session cap and "none during Session 1 onboarding" are
 * client rules (the server has no app-session boundary).
 */
@Injectable()
export class LobbyPopupService implements OnModuleInit {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly clock: ClockService,
    @Inject(forwardRef(() => UserService))
    private readonly users: UserService,
    private readonly states: LobbyPopupStateRepository,
    // BF34b #5: popup audience by segment (ADM-27).
    @Optional()
    @Inject(forwardRef(() => NotifSchedulerService))
    private readonly segments?: NotifSchedulerService,
  ) {}

  onModuleInit(): void {
    // ADM-07: the window sits inside one season.
    this.config.registerGuard('popups', async (next) => {
      const { seasons } = await this.config.get('season_calendar');
      const bad = next.items.find(
        (item) =>
          !windowInOneSeason(item, seasons, (s, at) =>
            this.clock.seasonIndex(s, at),
          ),
      );
      if (bad) {
        throw new BadRequestException({
          message: `${bad.id}: the window must sit inside one season`,
          code: 'POPUP_WINDOW_SEASON',
        });
      }
    });
  }

  /** `GET /lobby/popups`: popups this Captain may see now, priority first. */
  async eligible(
    userId: string,
    client: { build?: number; platform?: PopupPlatform; lang: Language },
  ): Promise<{ data: LobbyPopupsView }> {
    const now = this.clock.now();
    const popups = await this.config.get('popups');
    const fits = popups.items.filter(
      (item) => popupLive(item, now) && popupFitsClient(item, client),
    );
    const live = await this.inAudience(userId, fits);
    if (live.length === 0) {
      return { data: { max_per_session: popups.max_per_session, items: [] } };
    }
    const [completedMatches, rows] = await Promise.all([
      this.completedMatches(userId),
      this.states.findForUser(userId),
    ]);
    const byId = new Map(rows.map((row) => [row.popupId, row]));
    const ctx = {
      now,
      dayKey: this.clock.dayKey(now),
      completedMatches,
      cooldownH: popups.cooldown_h,
      lastCooldownShownAt: lastCooldownShown(rows, popups.items),
    };
    const items = live
      .filter((item) => popupBlock(item, byId.get(item.id), ctx) === null)
      .sort(byPopupPriority)
      .map((item) => popupView(item, client.lang));
    return { data: { max_per_session: popups.max_per_session, items } };
  }

  /**
   * `POST /lobby/popups/:id/shown`: counts one impression. A replay of the
   * same `impression_id` returns the stored result; a popup that is not
   * live or not eligible for this Captain is refused (409).
   */
  async shown(
    userId: string,
    popupId: string,
    impressionId: string,
  ): Promise<{ data: PopupShownView }> {
    const now = this.clock.now();
    const popups = await this.config.get('popups');
    const item = popups.items.find((p) => p.id === popupId);
    if (!item) {
      throw new NotFoundException({
        message: `Popup ${popupId} not found`,
        code: 'POPUP_NOT_FOUND',
      });
    }
    const rows = await this.states.findForUser(userId);
    const state = rows.find((r) => r.popupId === popupId);
    if (state?.lastImpressionId === impressionId) {
      return { data: shownView(item, state, true, popups.cooldown_h) };
    }
    const inAudience = (await this.inAudience(userId, [item])).length === 1;
    const block = !inAudience
      ? 'audience'
      : popupLive(item, now)
        ? popupBlock(item, state, {
            now,
            dayKey: this.clock.dayKey(now),
            completedMatches: await this.completedMatches(userId),
            cooldownH: popups.cooldown_h,
            lastCooldownShownAt: lastCooldownShown(rows, popups.items),
          })
        : 'not_live';
    if (block) {
      // A concurrent request with the same impression may have just written it.
      const latest = await this.states.findOne(userId, popupId);
      if (latest?.lastImpressionId === impressionId) {
        return { data: shownView(item, latest, true, popups.cooldown_h) };
      }
      throw new ConflictException({
        message: `Popup ${popupId} cannot show now (${block})`,
        code: 'POPUP_NOT_ELIGIBLE',
        reason: block,
      });
    }
    const row = await this.states.recordShown({
      userId,
      popupId,
      impressionId,
      at: now,
      dayKey: this.clock.dayKey(now),
      windowFrom: new Date(item.window.from),
    });
    return {
      data: shownView(item, row, row.lastShownAt < now, popups.cooldown_h),
    };
  }

  /**
   * BF34b #5: keeps the popups whose audience holds this Captain ("all", or
   * a member of the segment now). Each segment is checked once per call; no
   * segment resolver (or a failure) hides the segment popups.
   */
  private async inAudience(
    userId: string,
    items: PopupItem[],
  ): Promise<PopupItem[]> {
    const ids = [
      ...new Set(items.map((i) => i.audience).filter((a) => a !== 'all')),
    ];
    const member = new Map<string, boolean>();
    await Promise.all(
      ids.map(async (id) => {
        let ok = false;
        try {
          ok = (await this.segments?.isInSegment(id, userId)) ?? false;
        } catch {
          ok = false;
        }
        member.set(id, ok);
      }),
    );
    return items.filter(
      (i) => i.audience === 'all' || member.get(i.audience) === true,
    );
  }

  private async completedMatches(userId: string): Promise<number> {
    const user = await this.users.findLeanById(userId, {
      completedMatches: 1,
    });
    if (!user) throw new NotFoundException('User do not found!');
    return user.completedMatches ?? 0;
  }

  /** Account purge (`lobby-popups` step). */
  deleteByUserId(userId: string): Promise<number> {
    return this.states.deleteByUserId(userId);
  }
}

/** Rows 14 + 16: every popup but Battle Pass waits the global cooldown. */
function shownView(
  item: PopupsConfig['items'][number],
  row: PopupStateRow,
  replay: boolean,
  cooldownH: number,
): PopupShownView {
  const hours = COOLDOWN_TARGET_KINDS.has(item.target.kind) ? cooldownH : 0;
  return {
    id: item.id,
    shown_at: row.lastShownAt.toISOString(),
    cooldown_ends_at: new Date(
      row.lastShownAt.getTime() + hours * HOUR_MS,
    ).toISOString(),
    replay,
  };
}
