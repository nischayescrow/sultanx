import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { LOBBY_DEFAULTS, type LobbyConfig } from './keys/lobby.schema';
import {
  DEFAULT_SELECTED_MODE,
  isSelectableMode,
  resolveSelectedMode,
  SELECTABLE_MODES,
} from './selected-mode';

function lobbyWith(patch: (l: LobbyConfig) => void): LobbyConfig {
  const lobby = structuredClone(LOBBY_DEFAULTS);
  patch(lobby);
  return lobby;
}

describe('Selected mode (Lobby Config #25–28)', () => {
  it('default for a new Captain is Drift Duel (LC-R28)', () => {
    expect(DEFAULT_SELECTED_MODE).toBe(GameModeCode.DRIFT_DUEL);
    expect(resolveSelectedMode(null, LOBBY_DEFAULTS)).toBe('drift_duel');
    expect(resolveSelectedMode(undefined, LOBBY_DEFAULTS)).toBe('drift_duel');
  });

  it('keeps a live launch mode', () => {
    for (const code of ['drift_duel', 'elimination', 'drift_club']) {
      expect(isSelectableMode(code, LOBBY_DEFAULTS)).toBe(true);
      expect(resolveSelectedMode(code, LOBBY_DEFAULTS)).toBe(code);
    }
  });

  it('Training is never the selected mode (direct button, LC-R26)', () => {
    expect(SELECTABLE_MODES).not.toContain(GameModeCode.TRAINING);
    expect(isSelectableMode('training', LOBBY_DEFAULTS)).toBe(false);
    expect(resolveSelectedMode('training', LOBBY_DEFAULTS)).toBe('drift_duel');
  });

  it('post-launch modes are not selectable while off (shown locked)', () => {
    for (const code of ['royal_chase', 'dhc_mini', 'dhc_long']) {
      expect(isSelectableMode(code, LOBBY_DEFAULTS)).toBe(false);
    }
  });

  it('a post-launch mode becomes selectable once its queue is on', () => {
    const lobby = lobbyWith((l) => {
      l.modes.royal_chase.auto_enabled = true;
    });
    expect(resolveSelectedMode('royal_chase', lobby)).toBe('royal_chase');
  });

  it('falls back to Drift Duel when the saved mode is locked (LC-R28)', () => {
    const lobby = lobbyWith((l) => {
      l.modes.elimination.auto_enabled = false;
      l.modes.elimination.custom_enabled = false;
      l.modes.elimination.when_off = 'locked';
    });
    expect(resolveSelectedMode('elimination', lobby)).toBe('drift_duel');
  });

  it('falls back to Drift Duel when the saved mode is hidden', () => {
    const lobby = lobbyWith((l) => {
      l.modes.drift_club.auto_enabled = false;
      l.modes.drift_club.custom_enabled = false;
      l.modes.drift_club.when_off = 'hidden';
    });
    expect(resolveSelectedMode('drift_club', lobby)).toBe('drift_duel');
  });

  it('a custom-only mode cannot be selected (PLAY needs the queue)', () => {
    const lobby = lobbyWith((l) => {
      l.modes.elimination.auto_enabled = false;
    });
    expect(isSelectableMode('elimination', lobby)).toBe(false);
  });

  it('rejects unknown codes and keeps the Duel fallback', () => {
    expect(isSelectableMode('DriftDual', LOBBY_DEFAULTS)).toBe(false);
    expect(resolveSelectedMode('nope', LOBBY_DEFAULTS)).toBe('drift_duel');
  });
});
