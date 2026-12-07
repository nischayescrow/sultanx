import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { LocalizationService } from '@/modules/localization/localization.service';
import { RemoteConfigService } from './config.service';
import type { LobbyConfig } from './keys/lobby.schema';
import { type LocalizedText, pickText } from './keys/localized-text';
import { maintenanceStateAt, type MaintenancePhase } from './app-status';

/** Room kinds from the match contract: auto (matchmade), custom (Room ID), solo (Training). */
export type MatchRoomKind = 'auto' | 'custom' | 'solo';

export interface ModeAvailability {
  code: GameModeCode;
  auto: boolean;
  custom: boolean;
  solo: boolean;
  /** Ranked activation: Duel/Elimination always; Royal Chase / DHC Mini by switch. */
  ranked: boolean;
  /** LC-R3: what the mode select shows. */
  state: 'available' | 'hidden' | 'locked';
  message: LocalizedText | null;
  /** LC-R3 'Will open by' timer (ISO instant); only while locked. */
  opens_at: string | null;
}

export const MODE_UNAVAILABLE = 'MODE_UNAVAILABLE';
export const MAINTENANCE = 'MAINTENANCE';

/**
 * Lobby Config mode switches (LC-R3–R7). Checked only when a new match is
 * created or joined (match ticket), never during or after a match, so a
 * match already running when a mode is switched off finishes and settles
 * normally (graceful drain, LC-R5).
 */
@Injectable()
export class ModeGateService {
  constructor(
    private readonly config: RemoteConfigService,
    private readonly localization: LocalizationService,
  ) {}

  async availability(code: GameModeCode): Promise<ModeAvailability> {
    return availabilityOf(code, await this.config.get('lobby'));
  }

  async all(): Promise<ModeAvailability[]> {
    const lobby = await this.config.get('lobby');
    return Object.values(GameModeCode).map((code) =>
      availabilityOf(code, lobby),
    );
  }

  async canStart(code: GameModeCode, kind: MatchRoomKind): Promise<boolean> {
    const mode = await this.availability(code);
    return mode[kind];
  }

  /**
   * 503 MAINTENANCE from the 5-minute warning on (MV-R1/R2: new matches are
   * paused; a running match is never cut). Training (`solo`) stays open in
   * every phase. 409 MODE_UNAVAILABLE (no penalty, LC-R4) when the mode is
   * off for this room kind.
   */
  async assertCanStart(
    code: GameModeCode,
    kind: MatchRoomKind,
    lang: Language = Language.ENGLISH,
  ): Promise<void> {
    const maintenance = maintenanceStateAt(
      await this.config.get('maintenance'),
      new Date(),
    );
    if (kind !== 'solo' && pausesNewMatches(maintenance.phase)) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: MAINTENANCE,
        message:
          pickText(maintenance.message, lang) ??
          this.localization.translateByI18('common.MaintenanceActive', lang),
      });
    }
    const mode = await this.availability(code);
    if (mode[kind]) return;
    throw new ConflictException({
      statusCode: 409,
      code: MODE_UNAVAILABLE,
      mode: code,
      message:
        pickText(mode.message, lang) ??
        this.localization.translateByI18('common.ModeUnavailable', lang),
    });
  }
}

/** New (non-Training) matches are paused from the 5-minute warning (MV-R1). */
export function pausesNewMatches(phase: MaintenancePhase): boolean {
  return phase === 'warning' || phase === 'active';
}

/**
 * Seconds an auto queue of `code` waits before bots fill (LC per-mode sheet);
 * null for Training and Drift Club, which have no bot fill.
 */
export function botFillWaitOf(
  code: GameModeCode,
  lobby: LobbyConfig,
): number | null {
  const m = lobby.modes;
  switch (code) {
    case GameModeCode.DRIFT_DUEL:
    case GameModeCode.ELIMINATION:
    case GameModeCode.ROYAL_CHASE:
    case GameModeCode.DHC_MINI:
    case GameModeCode.DHC_LONG:
      return m[code].bot_fill_wait_s;
    default:
      return null;
  }
}

/** Pure mapping from the `lobby` payload to one mode's availability. */
export function availabilityOf(
  code: GameModeCode,
  lobby: LobbyConfig,
): ModeAvailability {
  const m = lobby.modes;
  let auto = false;
  let custom = false;
  let solo = false;
  let ranked = false;
  let off: {
    when_off: 'hidden' | 'locked';
    message: ModeAvailability['message'];
    opens_at?: string | null;
  };

  switch (code) {
    case GameModeCode.TRAINING:
      solo = m.training.enabled;
      off = m.training;
      break;
    case GameModeCode.DRIFT_CLUB:
      ({ auto_enabled: auto, custom_enabled: custom } = m.drift_club);
      off = m.drift_club;
      break;
    case GameModeCode.DRIFT_DUEL:
    case GameModeCode.ELIMINATION:
      ({ auto_enabled: auto, custom_enabled: custom } = m[code]);
      ranked = true;
      off = m[code];
      break;
    case GameModeCode.ROYAL_CHASE:
    case GameModeCode.DHC_MINI:
      ({ auto_enabled: auto, custom_enabled: custom } = m[code]);
      ranked = m[code].ranked_enabled;
      off = m[code];
      break;
    case GameModeCode.DHC_LONG:
      ({ auto_enabled: auto, custom_enabled: custom } = m.dhc_long);
      off = m.dhc_long;
      break;
  }

  const open = auto || custom || solo;
  const state = open ? 'available' : off.when_off;
  return {
    code,
    auto,
    custom,
    solo,
    ranked,
    state,
    message: off.message,
    opens_at: state === 'locked' ? (off.opens_at ?? null) : null,
  };
}
