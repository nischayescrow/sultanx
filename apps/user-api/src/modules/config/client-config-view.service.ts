import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { RemoteConfigService } from './config.service';
import { availabilityOf } from './mode-gate.service';
import { pickText } from './keys/localized-text';
import { indexAt } from './prosperity.service';
import { ClockService } from '@/modules/clock/clock.service';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { ClientConfigView } from './types/client-config-view.types';
import type { SeasonDef } from './keys/season-calendar.schema';
import { AppStatusService } from './app-status.service';
import {
  byPopupPriority,
  popupFitsClient,
  popupLive,
  type PopupItem,
  type PopupPlatform,
} from './keys/popups.schema';
import type { ClientPopupView } from './types/client-config-view.types';
import { liveLobbyBackground } from './keys/lobby-background.schema';

/** Handoff #28: the client fetches config at boot, every 5 minutes and on resume. */
export const CLIENT_CONFIG_FETCH_INTERVAL_S = 300;

/** Builds the `GET /config/client` payload and its ETag. */
@Injectable()
export class ClientConfigViewService {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly appStatus: AppStatusService,
    private readonly clock: ClockService,
  ) {}

  async build(
    build: number | undefined,
    lang: Language,
    platform?: PopupPlatform,
  ): Promise<{ data: ClientConfigView; etag: string }> {
    const now = this.clock.now();
    const [
      scoring,
      flags,
      lobby,
      carGrab,
      prosperity,
      versionPolicy,
      maintenance,
      seasonCalendar,
      economy,
      popups,
      store,
      sceneLoading,
      lobbyBackground,
      client,
      maintenanceState,
    ] = await Promise.all([
      this.config.getActive('scoring'),
      this.config.getActive('flags'),
      this.config.getActive('lobby'),
      this.config.getActive('club_car_grab'),
      this.config.getActive('prosperity'),
      this.config.getActive('version_policy'),
      this.config.getActive('maintenance'),
      this.config.getActive('season_calendar'),
      this.config.getActive('economy'),
      this.config.getActive('popups'),
      this.config.getActive('store'),
      this.config.getActive('scene_loading'),
      this.config.getActive('lobby_background'),
      build === undefined
        ? Promise.resolve(null)
        : this.appStatus.buildStatus(build, lang, now),
      this.appStatus.maintenance(now),
    ]);
    const pending = prosperity.payload.changes.find(
      (c) => Date.parse(c.effective_from) > now.getTime(),
    );

    const data: ClientConfigView = {
      fetch_interval_s: CLIENT_CONFIG_FETCH_INTERVAL_S,
      versions: {
        scoring: scoring.version,
        flags: flags.version,
        lobby: lobby.version,
        club_car_grab: carGrab.version,
        prosperity: prosperity.version,
        version_policy: versionPolicy.version,
        maintenance: maintenance.version,
        season_calendar: seasonCalendar.version,
        economy: economy.version,
        popups: popups.version,
        store: store.version,
        scene_loading: sceneLoading.version,
        lobby_background: lobbyBackground.version,
      },
      client,
      maintenance: this.appStatus.maintenanceView(maintenanceState, lang),
      modes: Object.values(GameModeCode).map((code) => {
        const mode = availabilityOf(code, lobby.payload);
        return {
          code,
          state: mode.state,
          auto: mode.auto,
          custom: mode.custom,
          solo: mode.solo,
          ranked: mode.ranked,
          message: pickText(mode.message, lang),
          opens_at: mode.opens_at,
        };
      }),
      club: {
        room_size: lobby.payload.club.room_size,
        challenge_s: lobby.payload.club.challenge_s,
        roam_s: lobby.payload.club.roam_s,
        // Drift Club #69: Mode Select shows the admin room length
        room_min: lobby.payload.club.room_min ?? 60,
      },
      car_grab: carGrab.payload,
      prosperity: {
        index: indexAt(prosperity.payload.changes, now),
        next: pending
          ? { index: pending.index, effective_from: pending.effective_from }
          : null,
      },
      flags: flags.payload,
      scoring: scoring.payload,
      seasons: this.seasonsView(seasonCalendar.payload.seasons, now),
      economy: economy.payload,
      popups: {
        max_per_session: popups.payload.max_per_session,
        items: popups.payload.items
          .filter(
            (item) =>
              popupLive(item, now) &&
              popupFitsClient(item, { build, platform }),
          )
          .sort(byPopupPriority)
          .map((item) => popupView(item, lang)),
      },
      // Bundles are paused for launch (Discount Engine #5): M24 hides LIV-05 while off.
      store: { bundles_enabled: store.payload.bundles_enabled === true },
      // BF35 PLY-11 Scene Loading timings (Game Modes Structure #47-49, #51)
      scene_loading: sceneLoading.payload,
      // BF42 LOB-01 background (Lobby Config #33–35): only the key resolved on
      // the server clock (the client never sees schedules); it swaps it at the
      // next Lobby visit, a key its build lacks → Desert Plaza.
      lobby_bg_key: liveLobbyBackground(lobbyBackground.payload, now).key,
    };
    return { data, etag: etagFor(data) };
  }

  private seasonsView(
    seasons: readonly SeasonDef[],
    now: Date,
  ): ClientConfigView['seasons'] {
    return {
      current_season_id: this.clock.seasonIndex(seasons, now),
      list: seasons.map((season) => {
        const { start, end } = this.clock.seasonBounds(season.id, seasons);
        return {
          ...season,
          starts_at: start.toISOString(),
          ends_at: end.toISOString(),
        };
      }),
    };
  }
}

/** A popup as the client sees it, text in `lang` (English while `ar` is empty). */
export function popupView(item: PopupItem, lang: Language): ClientPopupView {
  return {
    id: item.id,
    target: item.target,
    title: pickText(item.title, lang),
    body: pickText(item.body, lang),
    cta: pickText(item.cta, lang),
    art: item.art,
    priority: item.priority,
    per_session: item.per_session,
    cooldown_h: item.cooldown_h,
    per_day: item.per_day,
    per_window: item.per_window,
    ends_at: item.window.to,
  };
}

/** Weak ETag over the response body. */
export function etagFor(data: unknown): string {
  const hash = createHash('sha1')
    .update(JSON.stringify(data))
    .digest('base64url');
  return `W/"${hash}"`;
}

/** True when an If-None-Match header lists this ETag (or `*`). */
export function etagMatches(
  header: string | string[] | undefined,
  etag: string,
): boolean {
  if (!header) return false;
  const values = (Array.isArray(header) ? header.join(',') : header)
    .split(',')
    .map((v) => v.trim());
  const bare = etag.replace(/^W\//, '');
  return values.some(
    (v) => v === '*' || v === etag || v.replace(/^W\//, '') === bare,
  );
}
