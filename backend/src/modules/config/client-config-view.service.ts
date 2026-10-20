import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { RemoteConfigService } from './config.service';
import { availabilityOf } from './mode-gate.service';
import { indexAt } from './prosperity.service';
import { ClockService } from '@/modules/clock/clock.service';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { ClientConfigView } from './types/client-config-view.types';
import { AppStatusService } from './app-status.service';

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
          message: mode.message?.[lang] ?? null,
        };
      }),
      club: {
        room_size: lobby.payload.club.room_size,
        challenge_s: lobby.payload.club.challenge_s,
        roam_s: lobby.payload.club.roam_s,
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
    };
    return { data, etag: etagFor(data) };
  }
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
