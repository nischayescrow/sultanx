import { catalogItem } from './catalog.data';
import {
  frameOrStarter,
  photoOrStarter,
  STARTER_FRAME_ID,
  STARTER_PHOTO_ID,
  identityIds,
} from './starter-identity';

/** BF35 (GDD 2026-12-02 · Starter Loadout, Equip Slots): Photo / Photo Frame are never empty. */
describe('starter photo / frame (PHO-S01 / PFR-S01)', () => {
  it('are hidden Common starter items, not for sale, at the -S## ids (900 + n)', () => {
    for (const [code, type] of [
      ['PHO-S01', 'photo'],
      ['PFR-S01', 'photo_frame'],
    ] as const) {
      const item = catalogItem(code)!;
      expect(item).toMatchObject({
        type,
        assetId: 901,
        rarity: 'common',
        hidden: true,
        neverSold: true,
        source: 'starter',
        priceRc: null,
        priceRg: null,
      });
    }
    expect([STARTER_PHOTO_ID, STARTER_FRAME_ID]).toEqual([901, 901]);
  });

  it('an empty read (null, missing, -1, junk) is the starter item; 0 and real ids stay', () => {
    for (const empty of [null, undefined, -1, -5, '', 'x', 2.5]) {
      expect(photoOrStarter(empty)).toBe(901);
      expect(frameOrStarter(empty)).toBe(901);
    }
    expect(photoOrStarter(0)).toBe(0);
    expect(frameOrStarter(0)).toBe(0);
    expect(photoOrStarter(1006)).toBe(1006);
    expect(frameOrStarter('3')).toBe(3);
  });

  it('BF70 · TC-304: a photo pack reads as its first photo (it has no picture)', () => {
    expect([1001, 1002, 1003].map(photoOrStarter)).toEqual([0, 6, 12]);
    // single photos of the Battle Pass stay
    expect(photoOrStarter(1006)).toBe(1006);
  });

  it('NFR-001 Classic Line is retired: kept (id never reused), archived, never sold, owners keep it', () => {
    expect(catalogItem('NFR-001')).toMatchObject({
      type: 'name_frame',
      assetId: 0,
      hidden: true,
      neverSold: true,
      lifecycle: 'archived',
      priceRc: null,
    });
    expect(catalogItem('NFR-S01')?.description).toContain('Name_frame_1');
  });
});

describe('identityIds (user report 2026-12-03: crew rows drew the board sample)', () => {
  it('sends the UI 2 ids when the read has them', () => {
    expect(
      identityIds({
        photo_id: 7,
        photo_frame_id: 4,
        name_frame_id: 10,
        avatar_id: 1,
      }),
    ).toEqual({ photo_id: 7, photo_frame_id: 4, name_frame_id: 10 });
  });

  it('falls back to the legacy ids, the starter items for an empty photo / frame, -1 for no name frame', () => {
    expect(identityIds({ avatar_id: 3, equipped_avatarFrame: 2 })).toEqual({
      photo_id: 3,
      photo_frame_id: 2,
      name_frame_id: -1,
    });
    expect(identityIds({ avatar_id: -1, equipped_avatarFrame: null })).toEqual({
      photo_id: 901,
      photo_frame_id: 901,
      name_frame_id: -1,
    });
    expect(identityIds(null)).toEqual({
      photo_id: 901,
      photo_frame_id: 901,
      name_frame_id: -1,
    });
  });
});
