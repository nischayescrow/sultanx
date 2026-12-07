import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { LOBBY_DEFAULTS } from '@/modules/config/keys/lobby.schema';
import {
  capacityOf,
  compareListRows,
  legacyModeType,
  nextHost,
  passwordValid,
  randomRoomCode,
  startNeeds,
  triesLeft,
} from './custom-room.rules';

describe('custom room rules (G05)', () => {
  it('Room ID is 4 digits, 1000–9999 (R7)', () => {
    expect(randomRoomCode(() => 0)).toBe('1000');
    expect(randomRoomCode(() => 0.999999)).toBe('9999');
    for (let i = 0; i < 500; i++) {
      expect(randomRoomCode()).toMatch(/^[1-9][0-9]{3}$/);
    }
  });

  it('capacity by mode; Drift Club from Lobby Config (R9)', () => {
    const lobby = structuredClone(LOBBY_DEFAULTS);
    lobby.club.room_size = 6;
    expect(capacityOf(GameModeCode.DRIFT_DUEL, lobby)).toBe(2);
    expect(capacityOf(GameModeCode.ELIMINATION, lobby)).toBe(5);
    expect(capacityOf(GameModeCode.DRIFT_CLUB, lobby)).toBe(6);
  });

  it('Start needs a full room in timed modes, 1 in Drift Club (R22)', () => {
    expect(startNeeds(GameModeCode.ELIMINATION, 5)).toBe(5);
    expect(startNeeds(GameModeCode.DRIFT_DUEL, 2)).toBe(2);
    expect(startNeeds(GameModeCode.DRIFT_CLUB, 8)).toBe(1);
  });

  it('password 4–8 characters (R8)', () => {
    expect(passwordValid('abc')).toBe(false);
    expect(passwordValid('abcd')).toBe(true);
    expect(passwordValid('abcdefgh')).toBe(true);
    expect(passwordValid('abcdefghi')).toBe(false);
    expect(passwordValid(' abcd')).toBe(false);
    expect(passwordValid(undefined)).toBe(false);
  });

  it('5 tries (R18)', () => {
    expect(triesLeft(1)).toBe(4);
    expect(triesLeft(5)).toBe(0);
    expect(triesLeft(9)).toBe(0);
  });

  it('list: most open slots first, then newest (R14)', () => {
    const rows = [
      { id: 'a', open: 1, createdAt: 3 },
      { id: 'b', open: 4, createdAt: 1 },
      { id: 'c', open: 1, createdAt: 9 },
    ];
    expect(rows.sort(compareListRows).map((r) => r.id)).toEqual(['b', 'c', 'a']);
  });

  it('Host passes to the longest-joined player (R23)', () => {
    const m = (id: string, t: number) => ({ userId: id, joinedAt: new Date(t) });
    expect(nextHost([m('x', 30), m('y', 10), m('z', 20)])?.userId).toBe('y');
    expect(nextHost([])).toBeNull();
  });

  it('legacy invite mode_type (FusionManager)', () => {
    expect(legacyModeType(GameModeCode.DRIFT_DUEL)).toBe(0);
    expect(legacyModeType(GameModeCode.ELIMINATION)).toBe(1);
    expect(legacyModeType(GameModeCode.DRIFT_CLUB)).toBe(5);
  });
});
