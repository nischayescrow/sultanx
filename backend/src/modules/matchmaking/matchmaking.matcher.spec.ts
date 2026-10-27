import { DEFAULT_RANK_LADDER } from '@/modules/rank-config/defaults/default-rank-config';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  formGroups,
  ladderPoints,
  type QueueCandidate,
} from './matchmaking.matcher';

const SEC = 1000;
const c = (
  userId: string,
  queuedAt: number,
  mmr = 0,
  pool: 'new' | 'open' = 'open',
): QueueCandidate => ({ userId, mmr, pool, queuedAt });

describe('ladderPoints (MMR, user decision 2026-10-27)', () => {
  const lp = (rank: PlayerRankNo, sub: number, xp: number) =>
    ladderPoints(DEFAULT_RANK_LADDER, rank, sub, xp);

  it('gives each rank entry of Rank_Algorithm #16', () => {
    expect(lp(PlayerRankNo.SALIK, 0, 0)).toBe(0);
    expect(lp(PlayerRankNo.SAQR, 1, 0)).toBe(200);
    expect(lp(PlayerRankNo.FURSAN, 1, 0)).toBe(1_700);
    expect(lp(PlayerRankNo.AMEER, 1, 0)).toBe(3_950);
    expect(lp(PlayerRankNo.MALIK, 1, 0)).toBe(6_950);
    expect(lp(PlayerRankNo.SULTAN_X, 0, 0)).toBe(12_950);
  });

  it('adds the sub-tiers below and the RXP in the sub-tier', () => {
    expect(lp(PlayerRankNo.SALIK, 0, 150)).toBe(150);
    expect(lp(PlayerRankNo.SAQR, 2, 50)).toBe(750);
    expect(lp(PlayerRankNo.SAQR, 3, 499)).toBe(1_699);
    expect(lp(PlayerRankNo.FURSAN, 3, 0)).toBe(3_200);
    expect(lp(PlayerRankNo.SULTAN_X, 0, 900)).toBe(13_850);
  });
});

describe('formGroups (Room R1/R3/R27/R28)', () => {
  const now = 100 * SEC;
  const duel = { size: 2, band: null, botFillWaitMs: 30 * SEC, now };

  it('pairs two searching Captains at once, longest wait first', () => {
    const groups = formGroups(
      [c('b', 90 * SEC), c('a', 80 * SEC), c('c', 95 * SEC)],
      duel,
    );
    expect(groups).toEqual([{ userIds: ['a', 'b'], aiFill: 0 }]);
  });

  it('never times out: a lone Captain waits until the bot-fill wait', () => {
    expect(formGroups([c('a', now - 29 * SEC)], duel)).toEqual([]);
    expect(formGroups([c('a', now - 30 * SEC)], duel)).toEqual([
      { userIds: ['a'], aiFill: 1 },
    ]);
  });

  it('keeps Captains outside the MMR band apart, then bots fill', () => {
    const banded = { ...duel, band: 500 };
    const rows = [c('a', now - 10 * SEC, 0), c('b', now - 5 * SEC, 1_700)];
    expect(formGroups(rows, banded)).toEqual([]);
    expect(formGroups(rows, { ...banded, band: 2_000 })).toEqual([
      { userIds: ['a', 'b'], aiFill: 0 },
    ]);
    const late = formGroups(
      [c('a', now - 40 * SEC, 0), c('b', now - 35 * SEC, 1_700)],
      banded,
    );
    expect(late).toEqual([
      { userIds: ['a'], aiFill: 1 },
      { userIds: ['b'], aiFill: 1 },
    ]);
  });

  it('band edge is inclusive; null band matches anyone', () => {
    const rows = [c('a', now - 1, 0), c('b', now - 2, 500)];
    expect(formGroups(rows, { ...duel, band: 500 })).toHaveLength(1);
    expect(formGroups(rows, { ...duel, band: 499 })).toHaveLength(0);
    expect(formGroups([c('a', 1, 0), c('b', 2, 99_999)], duel)).toHaveLength(1);
  });

  it('new-player pool Captains meet only each other', () => {
    const rows = [c('n1', now - 5 * SEC, 0, 'new'), c('o1', now - 4 * SEC)];
    expect(formGroups(rows, duel)).toEqual([]);
    expect(
      formGroups([...rows, c('n2', now - 1 * SEC, 0, 'new')], duel),
    ).toEqual([{ userIds: ['n1', 'n2'], aiFill: 0 }]);
  });

  it('Elimination fills 5; after the wait bots take the empty slots', () => {
    const elim = { ...duel, size: 5 };
    const rows = [c('a', now - 31 * SEC), c('b', now - 20 * SEC), c('c', now)];
    expect(formGroups(rows, elim)).toEqual([
      { userIds: ['a', 'b', 'c'], aiFill: 2 },
    ]);
    const full = ['a', 'b', 'c', 'd', 'e', 'f'].map((u, i) => c(u, now - i));
    // Six searching: the five longest waits (f first) fill the match.
    expect(formGroups(full, elim)).toEqual([
      { userIds: ['f', 'e', 'd', 'c', 'b'], aiFill: 0 },
    ]);
  });
});
