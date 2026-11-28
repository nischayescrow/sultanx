import { Types } from 'mongoose';
import { UserAccStatus, UserRole } from '@/modules/user/schemas/user.schema';
import { LadderSourceRepository } from './ladder-source.repository';

describe('LadderSourceRepository.hiddenUserIds', () => {
  const ids = Array.from({ length: 4 }, () => new Types.ObjectId());
  const rows = [
    { _id: ids[0], role: null, accStatus: UserAccStatus.ACTIVE },
    { _id: ids[1], role: UserRole.ADMIN, accStatus: UserAccStatus.ACTIVE },
    { _id: ids[2], role: null, accStatus: UserAccStatus.BLOCKED },
    {
      _id: ids[3],
      role: null,
      accStatus: UserAccStatus.ACTIVE,
      isTestAccount: true,
    },
  ];
  const find = jest.fn(() => ({ toArray: async () => rows }));
  const rankModel = { db: { collection: jest.fn(() => ({ find })) } };
  const repo = new LadderSourceRepository(
    rankModel as never,
    {} as never,
    {} as never,
  );

  it('hides staff, blocked and M26d QA test accounts; keeps a real Captain', async () => {
    const hidden = await repo.hiddenUserIds(ids.map(String));
    expect(hidden).toEqual(new Set([ids[1], ids[2], ids[3]].map(String)));
    expect(find).toHaveBeenCalledWith(expect.anything(), {
      projection: { _id: 1, role: 1, accStatus: 1, isTestAccount: 1 },
    });
  });
});
