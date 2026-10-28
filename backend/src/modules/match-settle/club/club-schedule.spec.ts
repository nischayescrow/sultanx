import {
  CLUB_CHALLENGES,
  grabOrdinal,
  isGrabSlot,
  pickChallenge,
  rankChallenge,
  slotAt,
  slotTimes,
} from './club-schedule';

const epoch = new Date('2026-11-03T20:00:00.000Z');
const clock = { epoch, challenge_s: 60, roam_s: 120 };
const at = (s: number) => new Date(epoch.getTime() + s * 1000);

describe('Drift Club schedule (DC-R15/R18/R20, G04)', () => {
  it('60 s challenge after 120 s free roam, cycling every 3:00', () => {
    expect(slotTimes(clock, 0)).toEqual({
      slot: 0,
      startsAt: at(120),
      endsAt: at(180),
    });
    expect(slotTimes(clock, 1)).toEqual({
      slot: 1,
      startsAt: at(300),
      endsAt: at(360),
    });
  });

  it('slotAt: the running slot, or the next one during free roam', () => {
    expect(slotAt(clock, at(0))).toBe(0);
    expect(slotAt(clock, at(150))).toBe(0);
    expect(slotAt(clock, at(179.999))).toBe(0);
    expect(slotAt(clock, at(180))).toBe(1);
    expect(slotAt(clock, at(359))).toBe(1);
    expect(slotAt(clock, at(360))).toBe(2);
  });

  it('Car Grab every Nth slot (default 4th; Lobby Config range 3–5), cycling the stack', () => {
    const four = [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => isGrabSlot(k, 4));
    expect(four).toEqual([3, 7]);
    expect([0, 1, 2, 3, 4, 5].filter((k) => isGrabSlot(k, 3))).toEqual([2, 5]);
    expect([0, 1, 2, 3, 4, 9].filter((k) => isGrabSlot(k, 5))).toEqual([4, 9]);
    expect(isGrabSlot(3, 0)).toBe(false);
    expect([3, 7, 11].map((k) => grabOrdinal(k, 4))).toEqual([0, 1, 2]);
  });

  it('pickChallenge: from the pool, the same for every caller', () => {
    const picks = Array.from({ length: 40 }, (_, k) => pickChallenge('room-a', k));
    for (const p of picks) expect(CLUB_CHALLENGES).toContain(p);
    expect(new Set(picks).size).toBe(2);
    expect(pickChallenge('room-a', 7)).toBe(pickChallenge('room-a', 7));
  });

  describe('rankChallenge (DC-R17: 3 / 2 / 1, ties share the higher prize, next place skipped)', () => {
    const prizes = [3, 2, 1];

    it('top 3 paid by place', () => {
      const out = rankChallenge(
        [
          { key: 'b', value: 4_800 },
          { key: 'a', value: 6_200 },
          { key: 'c', value: 4_100 },
          { key: 'd', value: 2_000 },
        ],
        prizes,
      );
      expect(out.map((r) => [r.key, r.position, r.prize])).toEqual([
        ['a', 1, 3],
        ['b', 2, 2],
        ['c', 3, 1],
        ['d', 4, 0],
      ]);
    });

    it('two firsts both get 3, the next is 3rd (1 RC)', () => {
      const out = rankChallenge(
        [
          { key: 'a', value: 500 },
          { key: 'b', value: 500 },
          { key: 'c', value: 300 },
          { key: 'd', value: 200 },
        ],
        prizes,
      );
      expect(out.map((r) => [r.key, r.position, r.prize])).toEqual([
        ['a', 1, 3],
        ['b', 1, 3],
        ['c', 3, 1],
        ['d', 4, 0],
      ]);
    });

    it('a tie for 2nd: both 2 RC, no 3rd prize', () => {
      const out = rankChallenge(
        [
          { key: 'a', value: 9 },
          { key: 'b', value: 5 },
          { key: 'c', value: 5 },
          { key: 'd', value: 1 },
        ],
        prizes,
      );
      expect(out.map((r) => r.prize)).toEqual([3, 2, 2, 0]);
      expect(out[3].position).toBe(4);
    });

    it('a value of 0 does not place (user decision G04)', () => {
      const out = rankChallenge(
        [
          { key: 'a', value: 0 },
          { key: 'b', value: 1 },
        ],
        prizes,
      );
      expect(out).toEqual([{ key: 'b', value: 1, position: 1, prize: 3 }]);
    });
  });
});
