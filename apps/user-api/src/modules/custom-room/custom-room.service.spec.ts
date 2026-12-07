import { Types } from 'mongoose';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { CustomRoomService } from './custom-room.service';
import { LIST_LIMIT } from './custom-room.rules';
import type { RoomRow } from './repositories/custom-room.repository';
import type { RoomMode } from './types/custom-room.types';

/**
 * ROOM-01 list (Room System #12–14) on `CustomRoomService.list`: one mode
 * tab, or `all` (every live mode in one list, each mode with its own rule).
 */
const NOW = new Date('2026-11-02T10:00:00.000Z');
const MIN = 60_000;

let seq = 0;
function row(
  mode: RoomMode,
  players: number,
  capacity: number,
  ageMin: number,
  over: Partial<RoomRow> = {},
): RoomRow {
  const members = Array.from({ length: players }, () => ({
    userId: new Types.ObjectId(),
    joinedAt: NOW,
    seenAt: NOW,
  }));
  const code = String(1000 + ++seq);
  return {
    _id: new Types.ObjectId(),
    code,
    activeCode: code,
    mode,
    visibility: 'public',
    password: null,
    capacity,
    state: 'waiting',
    hostId: members[0].userId,
    members,
    activeMembers: members.map((m) => m.userId),
    leftHosts: [],
    kicked: [],
    invites: [],
    startsAt: null,
    fusionSession: null,
    matchId: null,
    matches: 0,
    emptySince: null,
    clubChallenge: null,
    clubEndsAt: null,
    closedReason: null,
    closedAt: null,
    rev: 0,
    createdAt: new Date(NOW.getTime() - ageMin * MIN),
    ...over,
  };
}

describe('CustomRoomService.list (ROOM-01)', () => {
  let svc: CustomRoomService;
  const repo = { listOpen: jest.fn(), findActiveByMember: jest.fn() };
  const clock = { now: jest.fn(() => NOW) };
  const modeGate = { availability: jest.fn() };
  const cards = { cards: jest.fn() };

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new CustomRoomService(
      repo as never,
      clock as never,
      {} as never,
      modeGate as never,
      {} as never,
      {} as never,
      cards as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    modeGate.availability.mockResolvedValue({ custom: true });
    repo.findActiveByMember.mockResolvedValue(null);
    cards.cards.mockImplementation(
      async (_v: string, ids: string[]) =>
        new Map(
          ids.map((id) => [
            id,
            {
              card: {
                player_id: `7${id.slice(-9)}`,
                username: `Captain${id.slice(-4)}`,
              },
            },
          ]),
        ),
    );
  });

  it('all: every live mode in one list under one limit, most open slots first then newest; rows keep their mode (#13)', async () => {
    const duelOld = row(GameModeCode.DRIFT_DUEL, 1, 2, 3);
    const duelNew = row(GameModeCode.DRIFT_DUEL, 1, 2, 1);
    const elim = row(GameModeCode.ELIMINATION, 1, 5, 5);
    const elimPriv = row(GameModeCode.ELIMINATION, 2, 5, 2, {
      visibility: 'private',
      password: 'SAQR77',
    });
    const clubLobby = row(GameModeCode.DRIFT_CLUB, 1, 8, 9);
    const clubLive = row(GameModeCode.DRIFT_CLUB, 3, 8, 4, {
      state: 'live',
      clubEndsAt: new Date(NOW.getTime() + 20 * MIN),
    });
    // Drift Club #61: under 5 min left → hidden (late join closed).
    const clubEnding = row(GameModeCode.DRIFT_CLUB, 1, 8, 6, {
      state: 'live',
      clubEndsAt: new Date(NOW.getTime() + 4 * MIN),
    });
    repo.listOpen.mockResolvedValue([
      duelOld,
      clubEnding,
      elim,
      duelNew,
      clubLive,
      elimPriv,
      clubLobby,
    ]);
    repo.findActiveByMember.mockResolvedValue(elim);

    const v = await svc.list(String(new Types.ObjectId()), 'all');

    expect(repo.listOpen).toHaveBeenCalledWith(
      [
        { mode: GameModeCode.DRIFT_DUEL, timed: true },
        { mode: GameModeCode.ELIMINATION, timed: true },
        { mode: GameModeCode.DRIFT_CLUB, timed: false },
      ],
      LIST_LIMIT,
    );
    expect(v.mode).toBe('all');
    expect(v.rooms.map((r) => r.room_id)).toEqual(
      [clubLobby, clubLive, elim, elimPriv, duelNew, duelOld].map(
        (r) => r.code,
      ),
    );
    expect(v.rooms.map((r) => r.mode)).toEqual([
      GameModeCode.DRIFT_CLUB,
      GameModeCode.DRIFT_CLUB,
      GameModeCode.ELIMINATION,
      GameModeCode.ELIMINATION,
      GameModeCode.DRIFT_DUEL,
      GameModeCode.DRIFT_DUEL,
    ]);
    const live = v.rooms.find((r) => r.room_id === clubLive.code);
    expect(live).toMatchObject({
      state: 'live',
      players: 3,
      capacity: 8,
      ends_at: NOW.getTime() + 20 * MIN,
    });
    expect(v.rooms.find((r) => r.room_id === elimPriv.code)).toMatchObject({
      visibility: 'private',
      ends_at: null,
    });
    expect(v.rooms[0].host.username).toMatch(/^Captain/);
    expect(v.my_room_id).toBe(elim.code);
  });

  it.each([
    [GameModeCode.DRIFT_DUEL, true],
    [GameModeCode.ELIMINATION, true],
    [GameModeCode.DRIFT_CLUB, false],
  ] as const)(
    'one tab (%s): that mode only, as before',
    async (mode, timed) => {
      const r = row(mode, 1, mode === GameModeCode.DRIFT_DUEL ? 2 : 5, 1);
      repo.listOpen.mockResolvedValue([r]);

      const v = await svc.list(String(new Types.ObjectId()), mode);

      expect(repo.listOpen).toHaveBeenCalledWith([{ mode, timed }], LIST_LIMIT);
      expect(v.mode).toBe(mode);
      expect(v.rooms.map((x) => x.room_id)).toEqual([r.code]);
    },
  );
});
