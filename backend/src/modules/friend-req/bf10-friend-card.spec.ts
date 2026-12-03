import { FriendCardService } from './friend-card.service';

/**
 * BF10 (user 2026-11-24): a Captain with no photo / photo frame (Kanak §46 default-set cleanup) showed photo 0 in the
 * Friends rows and the SET-13 blocked list, because the friend card copied the legacy fields (0 = none, but 0 is a real
 * photo and PFR-001). The card now sends -1 for an empty slot.
 */
describe('BF10 friend card identity ids', () => {
  const profile = (extra: Record<string, unknown>) => ({
    id: '2580749427',
    first_name: 'Guest#5040443',
    rank_id: 6,
    rank_text: 'Salik',
    level: 1,
    avatar_id: 0,
    equipped_avatarFrame: 0,
    equipped_nameFrame: 10,
    ...extra,
  });

  const build = (p: Record<string, unknown>) => {
    const users = {
      getProfilesByMongoUserId: jest
        .fn()
        .mockResolvedValue(new Map([['u1', p]])),
      recentRenames: jest.fn().mockResolvedValue(new Map()),
    };
    const svc = new FriendCardService(
      users as never,
      { getUserLang: jest.fn().mockResolvedValue('en') } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const s = svc as unknown as { crewTags: jest.Mock; subTiers: jest.Mock };
    s.crewTags = jest.fn().mockResolvedValue(new Map());
    s.subTiers = jest.fn().mockResolvedValue(new Map());
    return svc;
  };

  it('no photo / frame → the starter items PHO-S01 / PFR-S01 (BF35, never empty); the starter name frame stays 10', async () => {
    const svc = build(
      profile({ photo_id: -1, photo_frame_id: -1, name_frame_id: 10 }),
    );
    const card = (await svc.cards('viewer', ['u1'])).get('u1')!.card;
    expect([card.photo_id, card.photo_frame_id, card.name_frame_id]).toEqual([
      901, 901, 10,
    ]);
  });

  it('photo 0 / frame 0 are real items', async () => {
    const svc = build(
      profile({ photo_id: 0, photo_frame_id: 0, name_frame_id: 0 }),
    );
    const card = (await svc.cards('viewer', ['u1'])).get('u1')!.card;
    expect([card.photo_id, card.photo_frame_id, card.name_frame_id]).toEqual([
      0, 0, 0,
    ]);
  });

  it('a profile without the UI 2 ids falls back to the legacy fields', async () => {
    const svc = build(
      profile({ avatar_id: 4, equipped_avatarFrame: 7, equipped_nameFrame: 2 }),
    );
    const card = (await svc.cards('viewer', ['u1'])).get('u1')!.card;
    expect([card.photo_id, card.photo_frame_id, card.name_frame_id]).toEqual([
      4, 7, 2,
    ]);
  });
});
