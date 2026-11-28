import { CAR_GRAB_DEFAULTS } from '@/modules/config/keys/club.schema';
import { ClockService } from '@/modules/clock/clock.service';
import {
  AB_GRAB_FREQUENCY_PARAM,
  ClubService,
  clubRoomDayUnit,
} from './club.service';

/**
 * BF26 EX-017 "Car Grab cadence" (A/B Specs: unit = Drift Club room, the arm
 * fixed at room start for the room's whole life, even past midnight).
 */
type Arms = Record<
  string,
  { variant: string; params: object; paused: boolean }
>;

function setup(assigned: Arms) {
  const units: string[] = [];
  const exposed: unknown[][] = [];
  const config = { get: jest.fn(async () => CAR_GRAB_DEFAULTS) };
  const ab = {
    unitResolver: jest.fn(async (unit: string) => {
      expect(unit).toBe('room');
      return (id: string) => {
        units.push(id);
        return assigned;
      };
    }),
  };
  const exposures = {
    exposeOnce: jest.fn(async (...a: unknown[]) => {
      exposed.push(a);
      return true;
    }),
  };
  const deps: unknown[] = Array(17).fill(undefined);
  deps[5] = config;
  deps[13] = new ClockService();
  deps[15] = ab;
  deps[16] = exposures;
  const svc = new (
    ClubService as unknown as new (...a: unknown[]) => ClubService
  )(...deps);
  const priv = svc as unknown as {
    grabFor(m: unknown): Promise<{
      grab: typeof CAR_GRAB_DEFAULTS;
      arms: Array<[string, string]>;
    }>;
    exposeRoomTests(
      u: string,
      arms: Array<[string, string]>,
      humans: number,
      grab: typeof CAR_GRAB_DEFAULTS,
    ): void;
  };
  return { priv, units, exposed, ab };
}

const epoch = new Date('2027-01-08T10:00:00.000Z');
const room = (roomKind: string) => ({
  roomKind,
  fusionSession: 'club-r1',
  club: { epoch },
});
const B: Arms = {
  'EX-017': {
    variant: 'B',
    params: { [AB_GRAB_FREQUENCY_PARAM]: 3 },
    paused: false,
  },
};

describe('ClubService · EX-017 grab cadence per room-day', () => {
  it('a public room in arm B grabs every 3rd slot; the unit is room × day', async () => {
    const { priv, units } = setup(B);
    const { grab, arms } = await priv.grabFor(room('auto'));
    expect(grab.grab_slot_frequency).toBe(3);
    expect(arms).toEqual([['EX-017', 'B']]);
    expect(units).toEqual([
      clubRoomDayUnit('club-r1', new ClockService().dayKey(epoch)),
    ]);
  });

  it('the arm is fixed at room start: a 23:40 Riyadh room keeps it past midnight (Ashish 2026-11-28)', async () => {
    const late = new Date('2027-01-08T20:40:00.000Z'); // 23:40 Riyadh
    const day = new ClockService().dayKey(late);
    jest.useFakeTimers().setSystemTime(new Date('2027-01-08T21:30:00.000Z'));
    try {
      const { priv, units } = setup(B);
      await priv.grabFor({ ...room('auto'), club: { epoch: late } });
      expect(new ClockService().dayKey(new Date())).not.toBe(day);
      expect(units).toEqual([clubRoomDayUnit('club-r1', day)]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('custom (private) and solo rooms are excluded: live cadence, no arms', async () => {
    const { priv, ab } = setup(B);
    for (const kind of ['custom', 'solo']) {
      const { grab, arms } = await priv.grabFor(room(kind));
      expect(grab.grab_slot_frequency).toBe(
        CAR_GRAB_DEFAULTS.grab_slot_frequency,
      );
      expect(arms).toEqual([]);
    }
    expect(ab.unitResolver).not.toHaveBeenCalled();
  });

  it('control and paused keep the live cadence; paused exposes nothing', async () => {
    const control = setup({
      'EX-017': { variant: 'A', params: {}, paused: false },
    });
    expect(
      (await control.priv.grabFor(room('auto'))).grab.grab_slot_frequency,
    ).toBe(4);
    const paused = setup({
      'EX-017': { variant: 'B', params: {}, paused: true },
    });
    const p = await paused.priv.grabFor(room('auto'));
    expect(p.grab.grab_slot_frequency).toBe(4);
    expect(p.arms).toEqual([]);
  });

  it('Maulik §90: an arm value outside 3-5 keeps the live cadence', async () => {
    const withFreq = (f: number) =>
      setup({
        'EX-017': {
          variant: 'B',
          params: { [AB_GRAB_FREQUENCY_PARAM]: f },
          paused: false,
        },
      });
    for (const bad of [2, 6, 3.5]) {
      const t = withFreq(bad);
      expect(
        (await t.priv.grabFor(room('auto'))).grab.grab_slot_frequency,
      ).toBe(4);
    }
    const five = withFreq(5);
    expect(
      (await five.priv.grabFor(room('auto'))).grab.grab_slot_frequency,
    ).toBe(5);
  });

  it('EV-039 once per Captain, only in rooms with min_room_players humans', () => {
    const { priv, exposed } = setup(B);
    const arms: Array<[string, string]> = [['EX-017', 'B']];
    priv.exposeRoomTests('u1', arms, 3, CAR_GRAB_DEFAULTS);
    expect(exposed).toEqual([]);
    priv.exposeRoomTests('u1', arms, 4, CAR_GRAB_DEFAULTS);
    priv.exposeRoomTests('u1', arms, 5, CAR_GRAB_DEFAULTS);
    priv.exposeRoomTests('u2', arms, 4, CAR_GRAB_DEFAULTS);
    expect(exposed).toEqual([
      ['u1', 'EX-017', 'B'],
      ['u2', 'EX-017', 'B'],
    ]);
  });
});
