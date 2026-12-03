import { MatchmakingService } from './matchmaking.service';
import type { StandingIdentity } from '@/modules/match-settle/match-identity';

/**
 * Search / versus cards (PLY-04 / 07 / 10): every row carries the Captain's own
 * photo, photo frame, name frame and title (bots: the leased bot account's),
 * not the board's sample. Same ids as the result cards (G06): -1 = no name frame; an empty photo / frame is the
 * starter item PHO-S01 / PFR-S01 (BF35).
 */
const HUMAN = '64b000000000000000000001';
const RIVAL = '64b000000000000000000002';
const BOT = '64b000000000000000000003';

function service(
  read: (ids: string[]) => Promise<Map<string, StandingIdentity>>,
) {
  const repo = {
    byMatch: jest.fn(async () => [
      { userId: HUMAN, car: 'stallion' },
      { userId: RIVAL, car: null },
    ]),
  };
  const roster = {
    human: jest.fn(async (userId: string) => ({
      player_id: userId === HUMAN ? '3746024202' : '1111111111',
      display_name: userId === HUMAN ? 'MaulikPC123' : 'Rival',
      rank: { rank: 'SALIK', rank_id: 6 },
    })),
  };
  const users = { findLeanById: jest.fn(async () => ({ level: 2 })) };
  const reader = { read: jest.fn(read) };
  const none = {} as never;
  const s = new MatchmakingService(
    repo as never,
    none,
    roster as never,
    none,
    none,
    none,
    none,
    users as never,
    none,
    none,
    none,
    undefined,
    undefined,
    undefined,
    reader as never,
  );
  return { s, reader };
}

const match = {
  _id: 'm1',
  queue: {
    reserved: [HUMAN, RIVAL],
    bots: [
      {
        slot: 2,
        userId: BOT,
        seed: 1,
        profile: 'SALIK',
        playerId: '2222222222',
        displayName: 'Dune_Ghost',
      },
    ],
    botRank: { rank: 'SALIK', rank_id: 6 },
  },
};

type Players = (m: unknown, me: string) => Promise<Record<string, unknown>[]>;

describe('queue cards carry each seat identity', () => {
  it('humans and bots get their equipped photo, frames and title', async () => {
    const ids = new Map<string, StandingIdentity>([
      [
        HUMAN,
        {
          photo_id: -1,
          photo_frame_id: 0,
          name_frame_id: 3,
          title: { id: 1, name: 'Starter Captain' },
          car: null,
        },
      ],
      [
        BOT,
        {
          photo_id: 4,
          photo_frame_id: 2,
          name_frame_id: 1,
          title: null,
          car: { car_id: 1, skin_id: null, name: 'Desert Stallion' },
        },
      ],
    ]);
    const { s, reader } = service(async () => ids);
    const rows = await (s as unknown as { players: Players }).players(
      match,
      HUMAN,
    );

    expect(reader.read).toHaveBeenCalledWith([HUMAN, RIVAL, BOT]);
    expect(rows[0]).toMatchObject({
      display_name: 'MaulikPC123',
      you: true,
      photo_id: -1,
      photo_frame_id: 0,
      name_frame_id: 3,
      title: { id: 1, name: 'Starter Captain' },
    });
    // no inventory read for the rival: the starter photo / frame (BF35), never the board sample
    expect(rows[1]).toMatchObject({
      you: false,
      photo_id: 901,
      photo_frame_id: 901,
      name_frame_id: -1,
      title: null,
    });
    expect(rows[2]).toMatchObject({
      display_name: 'Dune_Ghost',
      photo_id: 4,
      photo_frame_id: 2,
      name_frame_id: 1,
      title: null,
    });
    // the queue's own `car` key stays the queued car key (no result-card car object)
    expect(rows[0].car).toBe('stallion');
    expect(rows[2].car).toBeNull();
  });

  it('a failed identity read leaves every card on the starter photo / frame (BF35), never failing the queue', async () => {
    const { s } = service(async () => {
      throw new Error('mongo down');
    });
    const rows = await (s as unknown as { players: Players }).players(
      match,
      HUMAN,
    );
    expect(rows).toHaveLength(3);
    for (const r of rows)
      expect(r).toMatchObject({
        photo_id: 901,
        photo_frame_id: 901,
        name_frame_id: -1,
        title: null,
      });
  });

  it('cardIdentity: no read = the starter photo / frame PHO-S01 / PFR-S01 (BF35), no name frame, no title', () => {
    expect(MatchmakingService.cardIdentity(undefined)).toEqual({
      photo_id: 901,
      photo_frame_id: 901,
      name_frame_id: -1,
      title: null,
    });
  });
});
