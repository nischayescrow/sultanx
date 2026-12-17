import { LadderBoardService } from './ladder-board.service';
import { LADDER_MIN_MATCHES } from './ladder/ladder-board.rules';
import type { LadderRowView } from './types/ladder-board.type';

/**
 * BF70 · TC-283 (Leaderboards #3): a Qualifying Captain on the Friends board
 * carries their ranked matches, so the badge reads "QUALIFYING · 2/5"
 * (board LB-19C). A placed Captain carries no count.
 */
describe('Friends board: the Qualifying badge count', () => {
  const ME = 'me';
  const NEW_FRIEND = 'new-friend';
  const PLACED = 'placed';
  const counts = new Map([
    [ME, LADDER_MIN_MATCHES],
    [NEW_FRIEND, 2],
    [PLACED, 9],
  ]);

  async function friendsRows(): Promise<LadderRowView[]> {
    const sources = {
      seasonPositions: () =>
        Promise.resolve(
          [ME, PLACED].map((userId) => ({
            userId,
            rank: 6,
            subTier: 1,
            rankXp: 10,
            at: 0,
          })),
        ),
      rankedMatchCounts: () => Promise.resolve(counts),
      hiddenUserIds: () => Promise.resolve(new Set<string>()),
      cards: (ids: string[]) =>
        Promise.resolve(
          new Map(
            ids.map((id) => [id, { playerId: id, name: id, deleted: false }]),
          ),
        ),
    };
    const svc = new LadderBoardService(
      sources as never,
      {
        seasonAt: () =>
          Promise.resolve({
            seasonId: 1,
            name: 'Season 1',
            startDate: '2027-01-01T00:00:00.000Z',
            endDate: '2027-02-01T00:00:00.000Z',
          }),
      } as never,
      { getActive: () => Promise.resolve({ ladder: [] }) } as never,
      { getAllFriendIds: () => Promise.resolve([NEW_FRIEND, PLACED]) } as never,
      {} as never,
      {} as never,
      { getUserLang: () => Promise.resolve('en') } as never,
      {} as never,
      { get: () => Promise.resolve({}) } as never,
    );
    const view = await (
      svc as unknown as {
        friends: (
          id: string,
          season: unknown,
        ) => Promise<{ top: LadderRowView[] }>;
      }
    ).friends(ME, {
      seasonId: 1,
      name: 'Season 1',
      startDate: '2027-01-01T00:00:00.000Z',
      endDate: '2027-02-01T00:00:00.000Z',
    });
    return view.top;
  }

  it('a friend under 5 ranked matches: qualifying, no place, 2 matches', async () => {
    const rows = await friendsRows();
    expect(rows.find((r) => r.player_id === NEW_FRIEND)).toMatchObject({
      qualifying: true,
      position: null,
      matches: 2,
    });
  });

  it('a placed friend carries no match count', async () => {
    const rows = await friendsRows();
    const placed = rows.find((r) => r.player_id === PLACED)!;
    expect(placed.qualifying).toBe(false);
    expect(placed.position).not.toBeNull();
    expect(placed).not.toHaveProperty('matches');
  });
});
