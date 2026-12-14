import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { AbService } from '@/modules/config/ab.service';
import { RemoteConfigService } from '@/modules/config/config.service';
import type { AbConfig, AbExperiment } from '@/modules/config/keys/ab.schema';
import { CALENDAR_WINDOWS_LAUNCH_2027 } from '@/modules/config/keys/calendar-windows.schema';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from '@/modules/config/testing/in-memory-config.repos';
import { ConfigEntryStatus } from '@/modules/config/types/config.types';
import { UserRole } from '@/modules/user/schemas/user.schema';
import {
  AB_ROLE_DENIED,
  CONFIG_NOT_APPROVER,
  ConfigAdminService,
  type StaffActor,
} from './config-admin.service';

/** M26 (Maulik §65 M1 + M4): `ab` roles per action and freeze windows. */
// One login per role (the id ends with the role number), so a sign-off is
// never by the drafter unless a test means it (BF61 same-login rule).
const as = (role: UserRole, reason = 'test'): StaffActor => ({
  actorId: `64b0000000000000000000${String(role).padStart(2, '0')}`,
  reason,
  role,
});

const exp = (over: Partial<AbExperiment> = {}): AbExperiment => ({
  exp_id: 'EX-003',
  name: 'Lobby banner copy',
  layer: 'LY-01',
  unit: 'user',
  state: 'draft',
  risk_tier: 'medium',
  traffic_bp: 1_000,
  geos: null,
  variants: [
    { id: 'A', control: true, weight_bp: 5_000, params: {} },
    { id: 'B', control: false, weight_bp: 5_000, params: {} },
  ],
  ...over,
});
const ab = (...experiments: AbExperiment[]): AbConfig => ({ experiments });

async function setup(now = new Date('2026-11-25T09:00:00.000Z')) {
  const clock = new ClockService();
  jest.spyOn(clock, 'now').mockImplementation(() => now);
  const redis = fakeRedis();
  const config = new RemoteConfigService(
    new InMemoryConfigEntries() as never,
    new InMemoryConfigSnapshots() as never,
    redis.service as never,
    redis.client as never,
    { record: jest.fn().mockResolvedValue(undefined) } as never,
    clock,
  );
  await config.onModuleInit();
  new AbService(config, { get: () => undefined } as never).onModuleInit();
  const service = new ConfigAdminService(
    config,
    { pushActivated: jest.fn() } as never,
    { pushActivated: jest.fn() } as never,
    {
      getStaffRole: (id: string) =>
        Promise.resolve(Number(id.slice(-2)) as UserRole),
    } as never,
  );
  /** Puts `payload` live as ADMIN (LEAD signs it off, BF61). */
  const live = async (payload: AbConfig) => {
    const d = await service.createDraft('ab', payload, as(UserRole.ADMIN));
    await service.approve('ab', d.version, as(UserRole.LEAD));
    return service.activate('ab', d.version, as(UserRole.ADMIN));
  };
  /**
   * The launch calendar (BF19 §75.8): the migration leaves a draft; an ADMIN
   * activates it in admin with a reason.
   */
  const launchCalendar = async () => {
    const d = await service.createDraft(
      'calendar_windows',
      CALENDAR_WINDOWS_LAUNCH_2027,
      as(UserRole.ADMIN, 'BF19 launch calendar'),
    );
    return service.activate(
      'calendar_windows',
      d.version,
      as(UserRole.ADMIN, 'BF19 launch calendar'),
    );
  };
  return { service, config, live, launchCalendar };
}

const err = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as Error & {
      getStatus(): number;
      getResponse(): { code?: string; message?: string };
    };
  }
  throw new Error('expected a rejection');
};

describe('ConfigAdminService · ab_roles (M26 §65 M1)', () => {
  it('defaults (BF34a #15, GDD Governance "Admin roles"): drafts by LIVE_OPS + DESIGN; LEAD / DESIGN approve; LEAD ramps', async () => {
    const { service, config } = await setup();
    await expect(config.get('ab_roles')).resolves.toEqual({
      create: ['ADMIN', 'LIVE_OPS', 'DESIGN'],
      edit: ['ADMIN', 'LIVE_OPS', 'DESIGN', 'LEAD'],
      approve: ['ADMIN', 'DESIGN', 'LEAD'],
      ramp: ['ADMIN', 'LEAD'],
    });
    for (const role of [UserRole.LIVE_OPS, UserRole.DESIGN]) {
      const d = await service.createDraft('ab', ab(exp()), as(role));
      expect(d.status).toBe(ConfigEntryStatus.DRAFT);
    }
    const e = await err(
      service.createDraft('ab', ab(exp()), as(UserRole.LEAD)),
    );
    expect(e).toBeInstanceOf(ForbiddenException);
    expect(e.getResponse().code).toBe(AB_ROLE_DENIED);
    expect(e.getResponse().message).toMatch(/cannot create experiments/);
  });

  it('High tier: DESIGN reviews but only LEAD signs the version off (BF34a #15, BF61)', async () => {
    const { service } = await setup();
    const high = await service.createDraft(
      'ab',
      ab(exp({ risk_tier: 'high' })),
      as(UserRole.DESIGN),
    );
    const e = await err(
      service.approve('ab', high.version, as(UserRole.DESIGN)),
    );
    expect(e).toBeInstanceOf(ForbiddenException);
    expect(e.getResponse()).toMatchObject({ code: AB_ROLE_DENIED });
    expect(e.getResponse().message).toMatch(/Live Ops manager \(LEAD\)/);
    await expect(
      service.approve('ab', high.version, as(UserRole.LEAD)),
    ).resolves.toMatchObject({ approved_at: expect.any(String) });
  });

  it('LEAD still cannot edit keys it is no editor of', async () => {
    const { service } = await setup();
    expect(
      await err(service.createDraft('flags', {}, as(UserRole.LEAD))),
    ).toBeInstanceOf(ForbiddenException);
  });

  it('the role list is config: LIVE_OPS may draft once ab_roles says so, but not ramp', async () => {
    const { service, live } = await setup();
    const roles = await service.createDraft(
      'ab_roles',
      {
        create: ['ADMIN', 'LEAD', 'LIVE_OPS'],
        edit: ['ADMIN', 'LEAD', 'LIVE_OPS'],
        approve: ['ADMIN', 'LEAD'],
        ramp: ['ADMIN', 'LEAD'],
      },
      as(UserRole.ADMIN, 'Ashish §50 mapping'),
    );
    await service.activate('ab_roles', roles.version, as(UserRole.ADMIN));
    await service.createDraft('ab', ab(exp()), as(UserRole.LIVE_OPS));

    await live(ab(exp({ state: 'approved', risk_tier: 'low' })));
    const e = await err(
      service.createDraft(
        'ab',
        ab(exp({ state: 'running', risk_tier: 'low' })),
        as(UserRole.LIVE_OPS),
      ),
    );
    expect(e.getResponse().code).toBe(AB_ROLE_DENIED);
    expect(e.getResponse().message).toMatch(/cannot ramp/);
  });

  it('ab_roles keeps ADMIN on every action and needs a reason', async () => {
    const { service } = await setup();
    const noAdmin = await err(
      service.createDraft(
        'ab_roles',
        { create: ['LEAD'], edit: ['LEAD'], approve: ['LEAD'], ramp: ['LEAD'] },
        as(UserRole.ADMIN),
      ),
    );
    expect(noAdmin).toBeInstanceOf(BadRequestException);
    expect(
      await err(
        service.createDraft(
          'ab_roles',
          {
            create: ['ADMIN'],
            edit: ['ADMIN'],
            approve: ['ADMIN'],
            ramp: ['ADMIN'],
          },
          as(UserRole.ADMIN, ' '),
        ),
      ),
    ).toBeInstanceOf(BadRequestException);
    expect(
      await err(
        service.createDraft(
          'ab_roles',
          {
            create: ['ADMIN'],
            edit: ['ADMIN'],
            approve: ['ADMIN'],
            ramp: ['ADMIN'],
          },
          as(UserRole.LEAD),
        ),
      ),
    ).toBeInstanceOf(ForbiddenException);
  });

  it('approve: ab uses ab_roles.approve; other keys are LEAD only (BF61)', async () => {
    const { service } = await setup();
    const d = await service.createDraft(
      'ab',
      ab(exp({ risk_tier: 'high' })),
      as(UserRole.ADMIN),
    );
    const e = await err(service.approve('ab', d.version, as(UserRole.DESIGN)));
    expect(e.getResponse().code).toBe(AB_ROLE_DENIED);
    // BF61 (Lobby Config #11): ADMIN no longer signs off High tier.
    const a = await err(service.approve('ab', d.version, as(UserRole.ADMIN)));
    expect(a.getResponse().code).toBe(AB_ROLE_DENIED);
    await expect(
      service.approve('ab', d.version, as(UserRole.LEAD)),
    ).resolves.toMatchObject({ approved_at: expect.any(String) });

    const f = await service.createDraft(
      'flags',
      { x: true },
      as(UserRole.LIVE_OPS),
    );
    const g = await err(
      service.approve('flags', f.version, as(UserRole.LIVE_OPS)),
    );
    expect(g).toBeInstanceOf(ForbiddenException);
    expect(g.getResponse().code).toBe(CONFIG_NOT_APPROVER);
  });
});

describe('ab freeze windows (M26 §65 M4)', () => {
  // BF19: GCC launch month 1–28 Feb; Ramadan 8 Feb – 10 Mar (pick days in one window only).
  const inGcc = new Date('2027-02-03T09:00:00.000Z');
  const inRamadan = new Date('2027-03-05T09:00:00.000Z');

  it('GCC launch month: no Medium/High starts; Low runs', async () => {
    const { service, live, launchCalendar } = await setup(inGcc);
    await launchCalendar();
    await live(
      ab(
        exp({ state: 'approved' }),
        exp({
          exp_id: 'EX-004',
          layer: 'LY-04',
          state: 'approved',
          risk_tier: 'low',
        }),
      ),
    );
    const e = await err(
      service.createDraft(
        'ab',
        ab(
          exp({ state: 'running' }),
          exp({
            exp_id: 'EX-004',
            layer: 'LY-04',
            state: 'approved',
            risk_tier: 'low',
          }),
        ),
        as(UserRole.LEAD),
      ),
    );
    expect(e).toBeInstanceOf(BadRequestException);
    expect(e.getResponse()).toMatchObject({ code: 'AB_FREEZE_WINDOW' });
    expect(e.getResponse().message).toMatch(
      /EX-003 cannot start .* GCC launch month/,
    );
    await expect(
      service.createDraft(
        'ab',
        ab(
          exp({ state: 'approved' }),
          exp({
            exp_id: 'EX-004',
            layer: 'LY-04',
            state: 'running',
            risk_tier: 'low',
          }),
        ),
        as(UserRole.LEAD),
      ),
    ).resolves.toMatchObject({ status: ConfigEntryStatus.DRAFT });
  });

  it('Ramadan: no economy test starts; validate reports it', async () => {
    const { service, live, launchCalendar } = await setup(inRamadan);
    await launchCalendar();
    const econ = exp({ exp_id: 'EX-008', layer: 'LY-02', risk_tier: 'low' });
    await live(ab({ ...econ, state: 'approved' }));
    const v = await service.validate('ab', ab({ ...econ, state: 'running' }));
    expect(v).toMatchObject({ valid: false });
    expect(JSON.stringify(v)).toMatch(/economy\/pricing/);
  });

  it('no dates until an ADMIN activates the launch calendar (§75.8)', async () => {
    const { service, config, live } = await setup(inGcc);
    await live(ab(exp({ state: 'approved' })));
    const run = ab(exp({ state: 'running' }));
    await expect(service.validate('ab', run)).resolves.toMatchObject({
      valid: true,
    });
    const d = await service.createDraft(
      'calendar_windows',
      CALENDAR_WINDOWS_LAUNCH_2027,
      as(UserRole.ADMIN, 'BF19 launch calendar'),
    );
    expect(d.status).toBe(ConfigEntryStatus.DRAFT);
    const denied = await err(
      service.activate('calendar_windows', d.version, as(UserRole.LEAD)),
    );
    expect(denied).toBeInstanceOf(ForbiddenException);
    await service.activate(
      'calendar_windows',
      d.version,
      as(UserRole.ADMIN, 'BF19 launch calendar'),
    );
    expect((await config.get('calendar_windows')).ramadan).toEqual({
      from: '2027-02-07T21:00:00.000Z',
      to: '2027-03-10T21:00:00.000Z',
      geos: [],
    });
    await expect(service.validate('ab', run)).resolves.toMatchObject({
      valid: false,
    });
  });

  it('outside the windows the same start is allowed', async () => {
    const { service, live } = await setup();
    await live(ab(exp({ state: 'approved' })));
    await expect(
      service.validate('ab', ab(exp({ state: 'running' }))),
    ).resolves.toMatchObject({ valid: true });
  });
});
