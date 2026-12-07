import {
  GameModeCode,
  isGameModeCode,
} from '@/modules/gamemode/types/game-mode-code';
import type { LobbyConfig } from './keys/lobby.schema';
import { availabilityOf } from './mode-gate.service';

/** LC-R28: a new Captain's selected mode, and the fallback when it is off. */
export const DEFAULT_SELECTED_MODE = GameModeCode.DRIFT_DUEL;

/**
 * Modes PLAY can start from the Lobby card (LC-R26/R27). Training is a direct
 * button in Mode Select, never the selected mode.
 */
export const SELECTABLE_MODES: readonly GameModeCode[] = Object.values(
  GameModeCode,
).filter((code) => code !== GameModeCode.TRAINING);

/**
 * LC-R26: a mode can be selected only while PLAY can start it, i.e. its
 * auto queue / public room is on. Locked and hidden modes (LC-R3) and
 * custom-only modes are not selectable.
 */
export function isSelectableMode(code: unknown, lobby: LobbyConfig): boolean {
  if (!isGameModeCode(code) || code === GameModeCode.TRAINING) return false;
  return availabilityOf(code, lobby).auto;
}

/**
 * LC-R28: the mode the Lobby card shows. The stored choice is kept as is;
 * when it is unset or the admin has switched it off, the server answers
 * Drift Duel.
 */
export function resolveSelectedMode(
  stored: string | null | undefined,
  lobby: LobbyConfig,
): GameModeCode {
  return isSelectableMode(stored, lobby)
    ? (stored as GameModeCode)
    : DEFAULT_SELECTED_MODE;
}
