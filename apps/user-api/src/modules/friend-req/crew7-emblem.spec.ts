import { FriendCardService } from './friend-card.service';

/**
 * Crew #7 (Ashish 2026-12-03): a small crew emblem shows wherever the crew tag shows. The friend card (Friends
 * lists, Recent, search, SET-13) sends the crew's equipped emblem id beside its tag; no crew → both null.
 */
describe('Crew #7 friend card emblem', () => {
  const profile = (id: string) => ({
    id,
    first_name: 'pc2_' + id,
    rank_id: 1,
    rank_text: 'Hawi',
    level: 3,
  });

  const build = () => {
    const users = {
      getProfilesByMongoUserId: jest.fn().mockResolvedValue(
        new Map([
          ['u1', profile('1000000001')],
          ['u2', profile('1000000002')],
        ]),
      ),
      recentRenames: jest.fn().mockResolvedValue(new Map()),
    };
    const crewMembers = {
      findByUserIds: jest
        .fn()
        .mockResolvedValue([{ userId: 'u1', crewId: 'c1' }]),
    };
    const crews = {
      findCardsByIds: jest
        .fn()
        .mockResolvedValue([
          { id: 'c1', tag: 'DKNG', name: 'Desert Kings', emblemId: 12 },
        ]),
    };
    const svc = new FriendCardService(
      users as never,
      { getUserLang: jest.fn().mockResolvedValue('en') } as never,
      {} as never,
      crewMembers as never,
      crews as never,
    );
    const s = svc as unknown as { subTiers: jest.Mock };
    s.subTiers = jest.fn().mockResolvedValue(new Map());
    return { svc, crews };
  };

  it('a crew member card carries the tag and the equipped emblem id', async () => {
    const { svc, crews } = build();
    const cards = await svc.cards('viewer', ['u1', 'u2']);
    expect(crews.findCardsByIds).toHaveBeenCalledWith(['c1']);
    const c1 = cards.get('u1')!.card;
    expect([c1.crew_tag, c1.crew_emblem_id]).toEqual(['DKNG', 12]);
  });

  it('no crew: tag and emblem are null', async () => {
    const { svc } = build();
    const c2 = (await svc.cards('viewer', ['u1', 'u2'])).get('u2')!.card;
    expect([c2.crew_tag, c2.crew_emblem_id]).toEqual([null, null]);
  });
});
