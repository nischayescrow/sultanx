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

describe('LadderSourceRepository.cards (Ashish 2026-12-03 Crew #7)', () => {
  const [inCrew, oldCrew, noCrew] = Array.from(
    { length: 3 },
    () => new Types.ObjectId(),
  );
  const crewA = new Types.ObjectId();
  const crewB = new Types.ObjectId();
  const byCollection: Record<string, unknown[]> = {
    users: [inCrew, oldCrew, noCrew].map((_id) => ({
      _id,
      playerId: 1,
      firstName: 'Captain',
    })),
    'player-inventory': [],
    'crew-members': [
      { userId: inCrew, crewId: crewA },
      { userId: oldCrew, crewId: crewB },
    ],
    // crewB is a pre-M11 crew with no stored emblem
    crews: [
      { _id: crewA, tag: 'DKNG', emblemId: 12 },
      { _id: crewB, tag: 'OASR' },
    ],
  };
  const rankModel = {
    db: {
      collection: jest.fn((name: string) => ({
        find: () => ({ toArray: async () => byCollection[name] }),
      })),
    },
  };
  const repo = new LadderSourceRepository(
    rankModel as never,
    {} as never,
    {} as never,
  );

  it('sends the crew emblem with the tag; Rukn for an old crew; none without a crew', async () => {
    const cards = await repo.cards([inCrew, oldCrew, noCrew].map(String));

    expect(cards.get(String(inCrew))).toMatchObject({
      crewTag: 'DKNG',
      crewEmblemId: 12,
    });
    expect(cards.get(String(oldCrew))).toMatchObject({
      crewTag: 'OASR',
      crewEmblemId: 1,
    });
    expect(cards.get(String(noCrew))).toMatchObject({
      crewTag: null,
      crewEmblemId: null,
    });
  });
});
