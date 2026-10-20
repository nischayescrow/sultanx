import {
  dueMsv,
  maintenanceStateAt,
  versionStatus,
  withMsv,
} from './app-status';
import {
  MAINTENANCE_DEFAULTS,
  maintenanceSchema,
  type MaintenanceConfig,
} from './keys/maintenance.schema';
import {
  VERSION_POLICY_DEFAULTS,
  versionPolicySchema,
  type VersionPolicyConfig,
} from './keys/version-policy.schema';

const ID = '01JAAAAAAAAAAAAAAAAAAAAAAA';
const MSG = { en: 'Back soon', ar: 'نعود قريبا' };

const policy = (p: Partial<VersionPolicyConfig>): VersionPolicyConfig => ({
  ...structuredClone(VERSION_POLICY_DEFAULTS),
  ...p,
});

describe('version policy (MV-R6–R10)', () => {
  it('no policy: nothing is blocked or nudged', () => {
    expect(versionStatus(1, VERSION_POLICY_DEFAULTS)).toEqual({
      update_required: false,
      update_recommended: false,
    });
  });

  it('build < MSV → hard block; MSV ≤ build < recommended → soft nudge', () => {
    const p = policy({ msv: 100, recommended: 105, latest: 106 });
    expect(versionStatus(99, p)).toEqual({
      update_required: true,
      update_recommended: false,
    });
    expect(versionStatus(100, p)).toEqual({
      update_required: false,
      update_recommended: true,
    });
    expect(versionStatus(105, p).update_recommended).toBe(false);
    expect(versionStatus(106, p).update_recommended).toBe(false);
  });

  describe('14-day auto-MSV (MV-R10)', () => {
    const released = '2026-10-01T10:00:00.000Z';
    const p = policy({
      msv: 100,
      recommended: 110,
      latest: 110,
      releases: [{ build: 110, released_at: released }],
    });

    it('not before 14 days', () => {
      expect(dueMsv(p, new Date('2026-10-15T09:59:59.000Z'))).toBeNull();
    });

    it('exactly 14 days after release the build is the MSV', () => {
      expect(dueMsv(p, new Date('2026-10-15T10:00:00.000Z'))).toBe(110);
    });

    it('takes the newest due release and never lowers the MSV', () => {
      const two = policy({
        msv: 100,
        releases: [
          { build: 105, released_at: '2026-09-01T00:00:00.000Z' },
          { build: 110, released_at: released },
          { build: 120, released_at: '2026-10-19T00:00:00.000Z' },
        ],
      });
      expect(dueMsv(two, new Date('2026-10-20T00:00:00.000Z'))).toBe(110);
      expect(
        dueMsv(
          policy({ ...two, msv: 110 }),
          new Date('2026-10-20T00:00:00.000Z'),
        ),
      ).toBeNull();
    });

    it('withMsv keeps recommended and latest at or above the new MSV', () => {
      const next = withMsv(
        policy({ msv: 100, recommended: 105, latest: 108 }),
        110,
      );
      expect(next).toMatchObject({ msv: 110, recommended: 110, latest: 110 });
      expect(versionPolicySchema.safeParse(next).success).toBe(true);
    });
  });

  it('schema: msv ≤ recommended ≤ latest, no duplicate releases, https URLs', () => {
    expect(
      versionPolicySchema.safeParse(policy({ msv: 5, recommended: 4 })).success,
    ).toBe(false);
    expect(
      versionPolicySchema.safeParse(policy({ recommended: 9, latest: 8 }))
        .success,
    ).toBe(false);
    expect(
      versionPolicySchema.safeParse(
        policy({
          releases: [
            { build: 3, released_at: '2026-10-01T00:00:00.000Z' },
            { build: 3, released_at: '2026-10-02T00:00:00.000Z' },
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      versionPolicySchema.safeParse(
        policy({ store_urls: { android: 'http://x', ios: null } }),
      ).success,
    ).toBe(false);
    expect(versionPolicySchema.safeParse(VERSION_POLICY_DEFAULTS).success).toBe(
      true,
    );
  });
});

describe('maintenance state (MV-R1–R3)', () => {
  const start = '2026-10-20T22:00:00.000Z';
  const scheduled: MaintenanceConfig = {
    scheduled: {
      id: ID,
      start_at: start,
      eta: '2026-10-21T00:00:00.000Z',
      message: MSG,
    },
    emergency: null,
  };

  it('nothing planned → none', () => {
    expect(maintenanceStateAt(MAINTENANCE_DEFAULTS, new Date()).phase).toBe(
      'none',
    );
  });

  it('scheduled → warning at T−5 min → active at start', () => {
    expect(
      maintenanceStateAt(scheduled, new Date('2026-10-20T21:54:59.000Z')).phase,
    ).toBe('scheduled');
    expect(
      maintenanceStateAt(scheduled, new Date('2026-10-20T21:55:00.000Z')).phase,
    ).toBe('warning');
    const active = maintenanceStateAt(scheduled, new Date(start));
    expect(active).toMatchObject({
      phase: 'active',
      kind: 'scheduled',
      id: ID,
      eta: '2026-10-21T00:00:00.000Z',
      message: MSG,
    });
  });

  it('an emergency is active at once and wins over a scheduled window', () => {
    const both: MaintenanceConfig = {
      ...scheduled,
      emergency: {
        id: ID,
        started_at: '2026-10-20T10:00:00.000Z',
        eta: null,
        message: MSG,
      },
    };
    expect(
      maintenanceStateAt(both, new Date('2026-10-20T10:00:01.000Z')),
    ).toMatchObject({
      phase: 'active',
      kind: 'emergency',
    });
  });

  it('schema: eta must follow the start; both messages required', () => {
    expect(
      maintenanceSchema.safeParse({
        ...scheduled,
        scheduled: { ...scheduled.scheduled, eta: start },
      }).success,
    ).toBe(false);
    expect(
      maintenanceSchema.safeParse({
        ...scheduled,
        scheduled: { ...scheduled.scheduled, message: { en: 'x', ar: '' } },
      }).success,
    ).toBe(false);
    expect(maintenanceSchema.safeParse(scheduled).success).toBe(true);
  });
});
