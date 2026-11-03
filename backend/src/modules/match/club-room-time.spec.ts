import {
  CLUB_INVITE_LEAD_MS,
  CLUB_INVITE_MS,
  clubChallengeAllowed,
  clubClosedToJoin,
  clubGrabAllowed,
  clubHostInviteAt,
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

  it('Custom Room Host start: the 10 s invite opens 2 s after the press, the challenge when it ends (#16, D6)', () => {
    const press = at(42 * MIN);
    const { inviteAt, startedAt } = clubHostInviteAt(press);
    expect(CLUB_INVITE_LEAD_MS).toBe(2_000);
    expect(inviteAt.getTime() - press.getTime()).toBe(CLUB_INVITE_LEAD_MS);
    expect(startedAt.getTime() - inviteAt.getTime()).toBe(CLUB_INVITE_MS);
    // #62 is judged at the invite: a press at 3:01 left opens it at 2:59 left.
    expect(
      clubChallengeAllowed(
        ends,
        clubHostInviteAt(at(3 * MIN + 1_000)).inviteAt,
      ),
    ).toBe(false);
    expect(
      clubChallengeAllowed(
        ends,
        clubHostInviteAt(at(3 * MIN + 2_001)).inviteAt,
      ),
    ).toBe(true);
  });
});
