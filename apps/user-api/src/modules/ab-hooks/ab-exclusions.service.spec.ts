import { Types } from 'mongoose';
import { AntiCheatFlagStatus } from '../anti-cheat/schemas/anti-cheat-flag.schema';
import { SuspensionStatus } from '../support/types/support.types';
import { AbExclusionsService } from './ab-exclusions.service';

/** BF16 EX-007 "cheat-flagged" (A/B Specs, Ashish 2026-11-27). */
describe('AbExclusionsService.cheatFlagged', () => {
  const USER = '64b000000000000000000001';
  const NOW = new Date('2027-01-31T12:00:00Z');
  const SINCE = new Date('2027-01-01T12:00:00Z'); // NOW − 30 days

  function make(hit: { flag?: boolean; match?: boolean; susp?: boolean }) {
    const model = (yes?: boolean) => ({
      exists: jest.fn(async () => (yes ? { _id: new Types.ObjectId() } : null)),
    });
    const flags = model(hit.flag);
    const matches = model(hit.match);
    const suspensions = model(hit.susp);
    const svc = new AbExclusionsService(
      flags as never,
      matches as never,
      suspensions as never,
    );
    return { svc, flags, matches, suspensions };
  }

  it('clean Captain: not flagged; each source read with a 30-day window', async () => {
    const { svc, flags, matches, suspensions } = make({});
    expect(await svc.cheatFlagged(USER, NOW)).toBe(false);
    const uid = new Types.ObjectId(USER);
    expect(flags.exists).toHaveBeenCalledWith({
      userId: uid,
      $or: [
        { status: AntiCheatFlagStatus.OPEN },
        { status: AntiCheatFlagStatus.VOIDED, updatedAt: { $gte: SINCE } },
      ],
    });
    expect(matches.exists).toHaveBeenCalledWith({
      endedAt: { $gte: SINCE },
      participants: {
        $elemMatch: { userId: uid, 'settlement.state': 'voided' },
      },
    });
    expect(suspensions.exists).toHaveBeenCalledWith({
      userId: uid,
      status: { $ne: SuspensionStatus.REVERSED },
      startsAt: { $lte: NOW },
      $and: [
        { $or: [{ endsAt: null }, { endsAt: { $gte: SINCE } }] },
        { $or: [{ liftedAt: null }, { liftedAt: { $gte: SINCE } }] },
      ],
    });
  });

  it.each([
    ['an open review flag or a voided flag', { flag: true }],
    ['a voided match', { match: true }],
    ['a suspension', { susp: true }],
  ])('flagged by %s in the window', async (_n, hit) => {
    expect(await make(hit).svc.cheatFlagged(USER, NOW)).toBe(true);
  });

  it('an invalid id is not flagged and reads nothing', async () => {
    const { svc, flags } = make({ flag: true });
    expect(await svc.cheatFlagged('guest', NOW)).toBe(false);
    expect(flags.exists).not.toHaveBeenCalled();
  });

  it('a read failure throws (the caller falls back to control)', async () => {
    const { svc, matches } = make({});
    matches.exists.mockRejectedValueOnce(new Error('down'));
    await expect(svc.cheatFlagged(USER, NOW)).rejects.toThrow('down');
  });
});
