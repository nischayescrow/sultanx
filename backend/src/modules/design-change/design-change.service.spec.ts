import { ClockService } from '@/modules/clock/clock.service';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { Types } from 'mongoose';
import { DesignChangeService, requestCode } from './design-change.service';
import { DesignChangeController } from './design-change.controller';
import { ADMIN_ROLES_KEY } from '@/common/decorators/admin-roles.constant';

function fakeModel() {
  const rows: Record<string, unknown>[] = [];
  let id = 0;
  const sorted = () =>
    [...rows].sort((a, b) => (b.requestNo as number) - (a.requestNo as number));
  return {
    rows,
    findOne: () => ({
      sort: () => ({ lean: async () => sorted()[0] ?? null }),
    }),
    find: () => {
      let list = sorted();
      const chain = {
        sort: () => chain,
        skip: (n: number) => ((list = list.slice(n)), chain),
        limit: (n: number) => ((list = list.slice(0, n)), chain),
        lean: async () => list,
      };
      return chain;
    },
    countDocuments: async () => rows.length,
    create: async (doc: Record<string, unknown>) => {
      const row = {
        _id: `id${++id}`,
        createdAt: new Date('2027-01-05T10:00:00Z'),
        ...doc,
      };
      rows.push(row);
      return { toObject: () => ({ ...row }) };
    },
    updateOne: async (
      q: { _id: unknown },
      u: { $set: Record<string, unknown> },
    ) => {
      Object.assign(rows.find((r) => r._id === q._id) ?? {}, u.$set);
    },
  };
}

const INPUT = {
  gdd_doc: 'Drift Scoring System',
  gdd_rule: 'Angle band 80–100°',
  change: 'Raise the peak band multiplier to 2.6',
  reason: 'Top band feels flat',
  source_page: 'ADM-45',
};

describe('BF34b NEW-6 design-change requests (Ashish #5)', () => {
  it('stores the request, audits it and emails Ashish; numbers run DCR-0001, DCR-0002', async () => {
    const model = fakeModel();
    const audit = { record: jest.fn(async () => undefined) };
    const mailer = { send: jest.fn(async () => ({ result: 'logged' })) };
    const service = new DesignChangeService(
      model as never,
      new ClockService(),
      audit as never,
      mailer as never,
    );
    const actor = {
      actorId: '64b000000000000000000002',
      role: UserRole.LIVE_OPS,
    };
    const first = await service.create(INPUT, actor);
    expect(first).toMatchObject({
      request_id: 'DCR-0001',
      gdd_doc: 'Drift Scoring System',
      source_page: 'ADM-45',
      proposer_role: 'LIVE_OPS',
      mail_result: 'logged',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        target: 'design_change:DCR-0001',
        reason: INPUT.reason,
      }),
      { actorId: actor.actorId },
    );
    expect(mailer.send).toHaveBeenCalledWith(
      expect.objectContaining({
        template: 'design_change_request',
        role: 'design',
        vars: expect.objectContaining({
          request_id: 'DCR-0001',
          proposer_role: 'LIVE_OPS',
        }),
      }),
    );
    expect((await service.create(INPUT, actor)).request_id).toBe('DCR-0002');

    const list = await service.list({ page: 1, limit: 25 });
    expect(list.total).toBe(2);
    expect(list.data.map((r) => r.request_id)).toEqual([
      'DCR-0002',
      'DCR-0001',
    ]);
    expect(model.rows[0].mailResult).toBe('logged');
  });

  it('formats the request code', () => {
    expect(requestCode(7)).toBe('DCR-0007');
    expect(requestCode(12345)).toBe('DCR-12345');
  });
});

describe('Ashish 2026-12-01 row 12: design-change statuses', () => {
  const ID = new Types.ObjectId();
  const setup = (status?: string) => {
    const row: Record<string, unknown> = {
      _id: ID,
      requestNo: 7,
      gddDoc: 'Drift Scoring System',
      gddRule: 'r',
      change: 'c',
      reason: 'why',
      sourcePage: null,
      proposerId: null,
      proposerRole: 'LIVE_OPS',
      mailResult: null,
      createdAt: new Date('2027-01-05T10:00:00Z'),
      ...(status ? { status } : {}),
    };
    const model = {
      findById: () => ({ lean: async () => ({ ...row }) }),
      findOneAndUpdate: (
        q: { status: unknown },
        u: { $set: Record<string, unknown> },
      ) => ({
        lean: async () => {
          const cur = (row.status as string | undefined) ?? null;
          const want = q.status as string | { $in: (string | null)[] };
          const ok =
            typeof want === 'string' ? cur === want : want.$in.includes(cur);
          if (!ok) return null;
          Object.assign(row, u.$set);
          return { ...row };
        },
      }),
    };
    const audit = { record: jest.fn(async () => undefined) };
    const service = new DesignChangeService(
      model as never,
      new ClockService(),
      audit as never,
    );
    return { service, audit, row };
  };
  const ashish = {
    actorId: String(new Types.ObjectId()),
    role: UserRole.DESIGN,
  };

  it('an old row without a status reads as submitted and moves to In review, audited', async () => {
    const { service, audit } = setup();
    const view = await service.setStatus(
      String(ID),
      { status: 'in_review' },
      ashish,
    );
    expect(view.status).toBe('in_review');
    expect(view.status_by).toBe(ashish.actorId);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        target: `design_change:${requestCode(7)}`,
        before: { status: 'submitted' },
        after: { status: 'in_review' },
      }),
      { actorId: ashish.actorId },
    );
  });

  it('follows the arrows: no skipping In review, Accepted / Rejected stay closed', async () => {
    await expect(
      setup().service.setStatus(String(ID), { status: 'accepted' }, ashish),
    ).rejects.toMatchObject({ status: 409 });
    for (const closed of ['accepted', 'rejected'] as const) {
      await expect(
        setup(closed).service.setStatus(
          String(ID),
          { status: 'in_review' },
          ashish,
        ),
      ).rejects.toMatchObject({ status: 409 });
    }
    // Row 17: Parked can only go back to In review.
    await expect(
      setup('parked').service.setStatus(
        String(ID),
        { status: 'accepted' },
        ashish,
      ),
    ).rejects.toMatchObject({ status: 409 });
    for (const status of ['accepted', 'parked'] as const) {
      await expect(
        setup('in_review').service.setStatus(String(ID), { status }, ashish),
      ).resolves.toMatchObject({ status });
    }
  });

  it('row 17: Ashish reopens a Parked request (Parked -> In review)', async () => {
    await expect(
      setup('parked').service.setStatus(
        String(ID),
        { status: 'in_review' },
        ashish,
      ),
    ).resolves.toMatchObject({ status: 'in_review' });
  });

  it('Rejected needs a reason, kept on the request', async () => {
    const { service } = setup('in_review');
    await expect(
      service.setStatus(
        String(ID),
        { status: 'rejected', reason: ' ' },
        ashish,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.setStatus(
        String(ID),
        { status: 'rejected', reason: 'Breaks the angle bands' },
        ashish,
      ),
    ).resolves.toMatchObject({
      status: 'rejected',
      status_reason: 'Breaks the angle bands',
    });
  });

  it('only Ashish (DESIGN) moves a request on, not ADMIN or LEAD', async () => {
    for (const role of [UserRole.ADMIN, UserRole.LEAD, UserRole.LIVE_OPS]) {
      await expect(
        setup().service.setStatus(
          String(ID),
          { status: 'in_review' },
          { actorId: null, role },
        ),
      ).rejects.toMatchObject({ status: 403 });
    }
  });
});

describe('§108 #6 ADM-45 roles', () => {
  const rolesOf = (fn: unknown) =>
    [
      ...(Reflect.getMetadata(ADMIN_ROLES_KEY, fn as object) as number[]),
    ].sort();

  it('everyone who can submit can view the list; only DESIGN moves a request (ADMIN always passes the guard)', () => {
    const p = DesignChangeController.prototype;
    const submitters = [
      UserRole.LIVE_OPS,
      UserRole.DESIGN,
      UserRole.LEAD,
    ].sort();
    expect(rolesOf(p.create)).toEqual(submitters);
    expect(rolesOf(p.list)).toEqual(submitters);
    expect(rolesOf(p.setStatus)).toEqual([UserRole.DESIGN]);
  });
});
