import {
  clubChallengeAllowed,
  clubClosedToJoin,
  clubGrabAllowed,
  clubRoomEndsAt,
  clubTimeLeftMs,
} from './club-room-time';

const MIN = 60_000;
const start = new Date('2026-11-04T07:00:00.000Z');
const ends = clubRoomEndsAt(start, 60);
const at = (msBeforeEnd: number) => new Date(ends.getTime() - msBeforeEnd);

describe('Drift Club Room Timer (#59–66)', () => {
  it('a 60-min room ends 60 min after its start (#59)', () => {
    expect(ends.getTime() - start.getTime()).toBe(60 * MIN);
    expect(clubTimeLeftMs(ends, at(42 * MIN + 10_000))).toBe(
      42 * MIN + 10_000,
    );
    expect(clubTimeLeftMs(ends, new Date(ends.getTime() + 1))).toBe(0);
    expect(clubTimeLeftMs(null, start)).toBeNull();
  });

  it('last 5 min: no new Captain or reconnect (#61, #65); a room without a timer always takes them', () => {
    expect(clubClosedToJoin(ends, at(5 * MIN + 1))).toBe(false);
    expect(clubClosedToJoin(ends, at(5 * MIN))).toBe(true);
    expect(clubClosedToJoin(ends, at(0))).toBe(true);
    expect(clubClosedToJoin(undefined, start)).toBe(false);
  });

  it('last 3 min: no challenge invite or Host start (#62); last 5 min: no Car Grab (#61)', () => {
    expect(clubChallengeAllowed(ends, at(3 * MIN + 1))).toBe(true);
    expect(clubChallengeAllowed(ends, at(3 * MIN))).toBe(false);
    expect(clubChallengeAllowed(null, start)).toBe(true);
    expect(clubGrabAllowed(ends, at(5 * MIN + 1))).toBe(true);
    expect(clubGrabAllowed(ends, at(5 * MIN))).toBe(false);
  });
});
