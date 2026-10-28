import { clubGrantKey, clubRoomKey } from './club.service';

describe('Drift Club room keys (G04: a Fusion session name can come back)', () => {
  const e1 = new Date('2026-11-04T07:00:00.000Z');
  const e2 = new Date('2026-11-04T09:00:00.000Z');

  it('a room is its Fusion session name + its clock epoch', () => {
    const match = {
      fusionSession: 'Room_MODE5_3f2c',
      club: { epoch: e1, roam_s: 120, challenge_s: 60 },
    } as never;
    expect(clubRoomKey(match)).toEqual({ room: 'Room_MODE5_3f2c', epoch: e1 });
  });

  it('the prize ledger key differs for a later room under the same name', () => {
    const a = clubGrantKey({ room: 'Room_MODE5_3f2c', epoch: e1 }, 0, 'u1');
    const b = clubGrantKey({ room: 'Room_MODE5_3f2c', epoch: e2 }, 0, 'u1');
    expect(a).toBe(`club:Room_MODE5_3f2c:${e1.getTime()}:0:u1:rc`);
    expect(b).not.toBe(a);
  });
});
