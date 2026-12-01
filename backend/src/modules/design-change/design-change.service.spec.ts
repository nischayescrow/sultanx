import { ClockService } from '@/modules/clock/clock.service';
import { UserRole } from '@/modules/user/schemas/user.schema';
import { DesignChangeService, requestCode } from './design-change.service';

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
