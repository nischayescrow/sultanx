/**
 * BF53 · QA TC-123: the NT-014 'Test drive the {car}' card (Notifications
 * NT-014: trigger 'store_view pedestal & no test_drive', timing 'Next session',
 * eligibility 'Match-10+ players', 14-day cap).
 */
import {
  NT014_MIN_MATCHES,
  StoreTestDriveService,
} from './store-test-drive.service';

type Row = {
  carCode: string;
  usedS?: number;
  drives?: number;
  cardAt?: Date | null;
  seenAt?: Date | null;
};

describe('BF53 · TC-123 NT-014 test drive card', () => {
  const NOW = new Date('2026-12-12T12:00:00.000Z');
  const SESSION = new Date('2026-12-12T11:30:00.000Z');
  let rows: Row[];
  let facts: { completedMatches: number; sessionStartedAt: Date | null };
  const repo = {
    testDrivesOf: jest.fn(() => Promise.resolve(rows)),
    markTestDriveSeen: jest.fn((_u: string, codes: string[], at: Date) => {
      for (const c of codes) {
        const r = rows.find((x) => x.carCode === c);
        if (r) r.seenAt = r.seenAt ?? at;
        else rows.push({ carCode: c, seenAt: at });
      }
      return Promise.resolve();
    }),
  };
  const clock = { now: jest.fn(() => NOW) };
  const users = {
    findLeanById: jest.fn(() =>
      Promise.resolve({ completedMatches: facts.completedMatches }),
    ),
  };
  const sessions = {
    currentStartedAt: jest.fn(() => Promise.resolve(facts.sessionStartedAt)),
  };
  const service = new StoreTestDriveService(
    repo as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    clock as never,
    {} as never,
    users as never,
    sessions as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    rows = [];
    facts = { completedMatches: 25, sessionStartedAt: SESSION };
  });

  it('a brand-new guest on its first Store visit gets no card (TC-123)', async () => {
    facts = { completedMatches: 0, sessionStartedAt: SESSION };
    expect(await service.cardCars('u1', ['CAR-007'])).toEqual([]);
    // the view is still the trigger for a later session
    expect(rows).toEqual([{ carCode: 'CAR-007', seenAt: NOW }]);
  });

  it('Match-10+: the car seen in this session gets its card in the next session, not now', async () => {
    expect(await service.cardCars('u1', ['CAR-007'])).toEqual([]);
    // same session, second look: still nothing
    expect(await service.cardCars('u1', ['CAR-007'])).toEqual([]);
    // next session (started after the first view)
    facts = {
      completedMatches: 25,
      sessionStartedAt: new Date('2026-12-12T15:00:00.000Z'),
    };
    clock.now.mockReturnValue(new Date('2026-12-12T15:05:00.000Z'));
    expect(await service.cardCars('u1', ['CAR-007'])).toEqual(['CAR-007']);
    // a later view never moves the first-view time
    expect(rows[0].seenAt).toEqual(NOW);
    clock.now.mockReturnValue(NOW);
  });

  it(`under ${NT014_MIN_MATCHES} matches: no card even in a later session`, async () => {
    rows = [{ carCode: 'CAR-007', seenAt: new Date('2026-12-01T10:00:00Z') }];
    facts = {
      completedMatches: NT014_MIN_MATCHES - 1,
      sessionStartedAt: SESSION,
    };
    expect(await service.cardCars('u1', ['CAR-007'])).toEqual([]);
    facts = { completedMatches: NT014_MIN_MATCHES, sessionStartedAt: SESSION };
    expect(await service.cardCars('u1', ['CAR-007'])).toEqual(['CAR-007']);
  });

  it('a test-driven car or a card shown in the last 14 days gets none', async () => {
    const seen = new Date('2026-12-01T10:00:00Z');
    rows = [
      { carCode: 'A', seenAt: seen, drives: 1 },
      { carCode: 'B', seenAt: seen, cardAt: new Date('2026-12-05T10:00:00Z') },
      { carCode: 'C', seenAt: seen, cardAt: new Date('2026-11-20T10:00:00Z') },
    ];
    expect(await service.cardCars('u1', ['A', 'B', 'C'])).toEqual(['C']);
    expect(repo.markTestDriveSeen).not.toHaveBeenCalled();
  });
});
