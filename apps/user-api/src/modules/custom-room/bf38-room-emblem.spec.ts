import { Types } from 'mongoose';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { FriendCardService } from '@/modules/friend-req/friend-card.service';
import { CustomRoomService } from './custom-room.service';
import type { RoomRow } from './repositories/custom-room.repository';
import type { RoomMode } from './types/custom-room.types';

/**
 * BF38 (Ashish Crew reply #10, Kanak §122): a Custom Room / Drift Club seat
 * carries the crew's equipped emblem id beside its tag, so the client draws the
 * emblem before the tag. One source: the crew record, through the M10 friend
 * card (`FriendCardService`, Crew #7). No crew → both null.
 */
const NOW = new Date('2026-12-03T10:00:00.000Z');

describe('BF38 room seats carry crew_emblem_id', () => {
  const crewed = new Types.ObjectId();
  const crewless = new Types.ObjectId();

  const room = (mode: RoomMode): RoomRow => {
    const members = [crewed, crewless].map((userId) => ({
      userId,
      joinedAt: NOW,
      seenAt: NOW,
    }));
    return {
      _id: new Types.ObjectId(),
      code: '4242',
      activeCode: '4242',
      mode,
      visibility: 'public',
      password: null,
      capacity: mode === GameModeCode.DRIFT_CLUB ? 8 : 2,
      state: 'waiting',
      hostId: crewed,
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
      createdAt: NOW,
    };
  };

  const build = (row: RoomRow) => {
    const profile = (pid: string) => ({
      id: pid,
      first_name: 'Captain' + pid.slice(-4),
      rank_id: 1,
      rank_text: 'Hawi',
      level: 3,
    });
    const users = {
      getProfilesByMongoUserId: jest.fn().mockResolvedValue(
        new Map([
          [String(crewed), profile('7000000001')],
          [String(crewless), profile('7000000002')],
        ]),
      ),
      recentRenames: jest.fn().mockResolvedValue(new Map()),
    };
    const crewMembers = {
      findByUserIds: jest
        .fn()
        .mockResolvedValue([{ userId: crewed, crewId: 'c1' }]),
    };
    const crews = {
      findCardsByIds: jest
        .fn()
        .mockResolvedValue([
          { id: 'c1', tag: 'DKNG', name: 'Desert Kings', emblemId: 12 },
        ]),
    };
    const cards = new FriendCardService(
      users as never,
      { getUserLang: jest.fn().mockResolvedValue('en') } as never,
      {} as never,
      crewMembers as never,
      crews as never,
    );
    (cards as unknown as { subTiers: jest.Mock }).subTiers = jest
      .fn()
      .mockResolvedValue(new Map());

    const repo = {
      findActiveByCode: jest.fn().mockResolvedValue(row),
      touchMember: jest.fn().mockResolvedValue(undefined),
    };
    const config = {
      get: jest.fn().mockResolvedValue({ club: { room_min: 30 } }),
    };
    const svc = new CustomRoomService(
      repo as never,
      { now: () => NOW } as never,
      config as never,
      {} as never,
      {} as never,
      {} as never,
      cards,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    // the room is already up to date (no state change to plan)
    jest
      .spyOn(
        svc as unknown as { reconcile: (r: RoomRow) => Promise<RoomRow> },
        'reconcile',
      )
      .mockImplementation(async (r: RoomRow) => r);
    return { svc, crews };
  };

  it.each([
    ['Custom Room', GameModeCode.DRIFT_DUEL],
    ['Drift Club', GameModeCode.DRIFT_CLUB],
  ])(
    '%s: a crew member seat has the tag + emblem id; a crewless seat has neither',
    async (_label, mode) => {
      const { svc, crews } = build(room(mode as RoomMode));
      const v = await svc.read(String(crewed), '4242');
      expect(crews.findCardsByIds).toHaveBeenCalledWith(['c1']);
      const seat = (pid: string) => v.players.find((p) => p.player_id === pid);
      expect(seat('7000000001')).toMatchObject({
        crew_tag: 'DKNG',
        crew_emblem_id: 12,
        host: true,
        me: true,
      });
      expect(seat('7000000002')).toMatchObject({
        crew_tag: null,
        crew_emblem_id: null,
        host: false,
        me: false,
      });
    },
  );
});
