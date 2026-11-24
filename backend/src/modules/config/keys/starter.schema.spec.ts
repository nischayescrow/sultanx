import { CONFIG_REGISTRY } from './registry';
import {
  STARTER_DEFAULTS,
  blankArtView,
  garageBlankArtView,
  starterArt,
  starterSchema,
} from './starter.schema';

/**
 * BF11 (Garage System › Starter Loadout + Equip Slots, GDD 2026-11-24): an empty Photo / Photo Frame slot shows the
 * default blank image (grey photo + plain frame) set in the admin panel. A placeholder, not an item.
 */
describe('BF11 starter config (blank photo / frame)', () => {
  it('is a registered config key with the grey photo + plain frame defaults', () => {
    expect(CONFIG_REGISTRY.starter.defaults).toEqual({
      blank_photo: 'grey_photo',
      blank_frame: 'plain_frame',
    });
    expect(starterSchema.safeParse(STARTER_DEFAULTS).success).toBe(true);
  });

  it('accepts another art key (the admin swaps the placeholder)', () => {
    const r = starterSchema.safeParse({
      blank_photo: 'grey_photo_v2',
      blank_frame: 'plain-frame.2',
    });
    expect(r.success).toBe(true);
  });

  it('trims the keys', () => {
    const r = starterSchema.parse({
      blank_photo: '  grey_photo ',
      blank_frame: 'plain_frame',
    });
    expect(r.blank_photo).toBe('grey_photo');
  });

  it.each([
    ['empty', { blank_photo: '', blank_frame: 'plain_frame' }],
    ['upper case', { blank_photo: 'Grey_Photo', blank_frame: 'plain_frame' }],
    ['a space', { blank_photo: 'grey photo', blank_frame: 'plain_frame' }],
    ['a URL', { blank_photo: 'https://x.y/a.png', blank_frame: 'plain_frame' }],
    ['too long', { blank_photo: 'g'.repeat(65), blank_frame: 'plain_frame' }],
    ['a number (an item id)', { blank_photo: 3, blank_frame: 'plain_frame' }],
    ['missing frame', { blank_photo: 'grey_photo' }],
    [
      'an unknown field',
      {
        blank_photo: 'grey_photo',
        blank_frame: 'plain_frame',
        item_id: 'PHO-000',
      },
    ],
  ])('refuses %s', (_label, payload) => {
    expect(starterSchema.safeParse(payload).success).toBe(false);
  });

  it('reads map the keys for the profile / friend-card (snake) and Garage (camel) shapes', () => {
    const cfg = { blank_photo: 'a', blank_frame: 'b' };
    expect(blankArtView(cfg)).toEqual({ photo: 'a', photo_frame: 'b' });
    expect(garageBlankArtView(cfg)).toEqual({ photo: 'a', photoFrame: 'b' });
  });

  describe('starterArt: the reads never fail over a placeholder', () => {
    it('the active payload', async () => {
      const cfg = { blank_photo: 'x1', blank_frame: 'y1' };
      await expect(
        starterArt({ get: jest.fn().mockResolvedValue(cfg) }),
      ).resolves.toEqual(cfg);
    });

    it.each([
      ['no config service', null],
      [
        'config throws',
        { get: jest.fn().mockRejectedValue(new Error('down')) },
      ],
      [
        'config answers nothing',
        { get: jest.fn().mockResolvedValue(undefined) },
      ],
    ])('%s → the defaults', async (_label, config) => {
      await expect(starterArt(config as never)).resolves.toEqual(
        STARTER_DEFAULTS,
      );
    });
  });
});
