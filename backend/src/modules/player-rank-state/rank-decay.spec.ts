import { computeInactivityDecay } from './rank-decay';

const grace = {
  graceDays: 7,
  xpPerDay: 20,
  floorXp: 0,
  timeZone: 'UTC',
};

describe('computeInactivityDecay', () => {
  const played = new Date('2026-01-01T00:00:00.000Z');

  it('returns null during the 7-day grace window', () => {
    expect(
      computeInactivityDecay({
        ...grace,
        now: new Date('2026-01-08T00:00:00.000Z'),
        lastRankedMatchAt: played,
        lastDecayAt: null,
        rankXp: 400,
      }),
    ).toBeNull();
  });

  it('applies −20 on the first calendar day after grace', () => {
    const now = new Date('2026-01-09T00:00:00.000Z');
    expect(
      computeInactivityDecay({
        ...grace,
        now,
        lastRankedMatchAt: played,
        lastDecayAt: null,
        rankXp: 400,
      }),
    ).toEqual({
      daysDue: 1,
      xpDelta: -20,
      nextLastDecayAt: now,
    });
  });

  it('catches up missed days in one tick', () => {
    const now = new Date('2026-01-12T00:00:00.000Z');
    const result = computeInactivityDecay({
      ...grace,
      now,
      lastRankedMatchAt: played,
      lastDecayAt: null,
      rankXp: 400,
    });
    // idle 11 days − 7 grace = 4
    expect(result).toEqual({
      daysDue: 4,
      xpDelta: -80,
      nextLastDecayAt: now,
    });
  });

  it('does not re-apply decay already recorded on lastDecayAt', () => {
    const now = new Date('2026-01-10T00:00:00.000Z');
    expect(
      computeInactivityDecay({
        ...grace,
        now,
        lastRankedMatchAt: played,
        lastDecayAt: new Date('2026-01-09T00:00:00.000Z'),
        rankXp: 380,
      }),
    ).toEqual({
      daysDue: 1,
      xpDelta: -20,
      nextLastDecayAt: now,
    });
  });

  it('clamps to floorXp and uses createdAt when lastRankedMatchAt is missing', () => {
    const now = new Date('2026-01-12T00:00:00.000Z');
    expect(
      computeInactivityDecay({
        ...grace,
        now,
        lastRankedMatchAt: null,
        lastDecayAt: null,
        createdAt: played,
        rankXp: 25,
      }),
    ).toEqual({
      daysDue: 4,
      xpDelta: -25,
      nextLastDecayAt: now,
    });
  });

  it('returns null when already at floor', () => {
    expect(
      computeInactivityDecay({
        ...grace,
        now: new Date('2026-01-20T00:00:00.000Z'),
        lastRankedMatchAt: played,
        lastDecayAt: null,
        rankXp: 0,
      }),
    ).toBeNull();
  });
});
