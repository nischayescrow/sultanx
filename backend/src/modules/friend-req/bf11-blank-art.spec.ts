import { FriendCardService } from './friend-card.service';
import { RemoteConfigService } from '../config/config.service';

/**
 * BF11 (Garage System › Starter Loadout, GDD 2026-11-24): an empty Photo / Photo Frame shows the admin's default blank
 * image. Friend cards (Friends rows, requests, search, Recent, blocked list, room players / Spectate) carry its art keys
 * next to the -1 ids; the ids never change (BF10) and the placeholder is never an item.
 */
describe('BF11 friend card blank art', () => {
  const profile = (extra: Record<string, unknown>) => ({
    id: '2580749427',
    first_name: 'Guest#5040443',
    rank_id: 6,
    rank_text: 'Salik',
    level: 1,
    ...extra,
  });

  const build = (p: Record<string, unknown>, starter?: jest.Mock) => {
    const users = {
      getProfilesByMongoUserId: jest.fn().mockResolvedValue(
        new Map([
          ['u1', p],
          ['u2', { ...p, id: '3465054133' }],
        ]),
      ),
      recentRenames: jest.fn().mockResolvedValue(new Map()),
    };
    const moduleRef = starter
      ? {
          get: jest.fn((token: unknown) => {
            if (token !== RemoteConfigService) throw new Error('unknown');
            return { get: starter };
          }),
        }
      : undefined;
    const svc = new FriendCardService(
      users as never,
      { getUserLang: jest.fn().mockResolvedValue('en') } as never,
      {} as never,
      {} as never,
      {} as never,
      moduleRef as never,
    );
    const s = svc as unknown as { crewTags: jest.Mock; subTiers: jest.Mock };
    s.crewTags = jest.fn().mockResolvedValue(new Map());
    s.subTiers = jest.fn().mockResolvedValue(new Map());
    return svc;
  };

  it('no photo / frame: -1 ids + the default placeholder art keys', async () => {
    const svc = build(
      profile({ photo_id: -1, photo_frame_id: -1, name_frame_id: 10 }),
    );
    const card = (await svc.cards('viewer', ['u1'])).get('u1')!.card;
    expect([card.photo_id, card.photo_frame_id, card.name_frame_id]).toEqual([
      -1, -1, 10,
    ]);
    expect(card.blank_art).toEqual({
      photo: 'grey_photo',
      photo_frame: 'plain_frame',
    });
  });

  it('the admin config is read once per batch and every card carries it', async () => {
    const starter = jest
      .fn()
      .mockResolvedValue({
        blank_photo: 'grey_photo_v2',
        blank_frame: 'plain_frame_v2',
      });
    const svc = build(
      profile({ photo_id: -1, photo_frame_id: 3, name_frame_id: 10 }),
      starter,
    );
    const cards = await svc.cards('viewer', ['u1', 'u2']);
    expect(starter).toHaveBeenCalledTimes(1);
    expect(starter).toHaveBeenCalledWith('starter');
    for (const id of ['u1', 'u2']) {
      expect(cards.get(id)!.card.blank_art).toEqual({
        photo: 'grey_photo_v2',
        photo_frame: 'plain_frame_v2',
      });
      expect(cards.get(id)!.card.photo_frame_id).toBe(3);
    }
    // each card has its own copy (a caller editing one card never changes another)
    expect(cards.get('u1')!.card.blank_art).not.toBe(
      cards.get('u2')!.card.blank_art,
    );
  });

  it('photo 0 / frame 0 stay real items', async () => {
    const svc = build(
      profile({ photo_id: 0, photo_frame_id: 0, name_frame_id: 0 }),
    );
    const card = (await svc.cards('viewer', ['u1'])).get('u1')!.card;
    expect([card.photo_id, card.photo_frame_id]).toEqual([0, 0]);
  });

  it('config down → the defaults, the cards still load', async () => {
    const starter = jest.fn().mockRejectedValue(new Error('redis down'));
    const svc = build(profile({ photo_id: -1, photo_frame_id: -1 }), starter);
    const card = (await svc.cards('viewer', ['u1'])).get('u1')!.card;
    expect(card.blank_art).toEqual({
      photo: 'grey_photo',
      photo_frame: 'plain_frame',
    });
  });
});
