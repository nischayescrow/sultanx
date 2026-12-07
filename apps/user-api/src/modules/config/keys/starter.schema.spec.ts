import { UserRole } from '../../user/schemas/user.schema';
import { upgradeStored } from '../config.service';
import { CONFIG_REGISTRY } from './registry';
import {
  STARTER_DEFAULTS,
  blankArtView,
  garageBlankArtView,
  starterArt,
  starterSchema,
  upgradeStoredStarter,
} from './starter.schema';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../../migrations/20261126160000-m26cStarterDefaults.js') as {
    upgrade: (p: unknown) => unknown;
  };

/**
 * BF11 (Garage System › Starter Loadout + Equip Slots, GDD 2026-11-24): an empty Photo / Photo Frame slot shows the
 * default blank image set in the admin panel. A placeholder, not an item.
 * M26c (GDD 2026-11-26, Ashish §38 / §42): set in ADM-15 Item catalog › Defaults as `starter.default_photo` /
 * `starter.default_frame`; final art Profile_100 (512²) + Frame_01 (236²) = client art keys `profile_100` / `frame_01`.
 */
describe('M26c ADM-15 Defaults: starter config (default photo / frame)', () => {
  it('is a registered config key with the final art as defaults (Profile_100 / Frame_01)', () => {
    expect(CONFIG_REGISTRY.starter.defaults).toEqual({
      default_photo: 'profile_100',
      default_frame: 'frame_01',
    });
    expect(starterSchema.safeParse(STARTER_DEFAULTS).success).toBe(true);
  });

  it('Live Ops edits it (ADM-15 is a Live Ops screen); Design kept', () => {
    expect(CONFIG_REGISTRY.starter.editors).toEqual([
      UserRole.LIVE_OPS,
      UserRole.DESIGN,
    ]);
  });

  it('accepts another art key (the admin swaps the placeholder)', () => {
    const r = starterSchema.safeParse({
      default_photo: 'profile_100_v2',
      default_frame: 'frame-01.2',
    });
    expect(r.success).toBe(true);
  });

  it('trims the keys', () => {
    const r = starterSchema.parse({
      default_photo: '  profile_100 ',
      default_frame: 'frame_01',
    });
    expect(r.default_photo).toBe('profile_100');
  });

  it.each([
    ['empty', { default_photo: '', default_frame: 'frame_01' }],
    ['upper case', { default_photo: 'Profile_100', default_frame: 'frame_01' }],
    ['a space', { default_photo: 'profile 100', default_frame: 'frame_01' }],
    [
      'a URL',
      { default_photo: 'https://x.y/a.png', default_frame: 'frame_01' },
    ],
    ['too long', { default_photo: 'g'.repeat(65), default_frame: 'frame_01' }],
    ['a number (an item id)', { default_photo: 3, default_frame: 'frame_01' }],
    ['missing frame', { default_photo: 'profile_100' }],
    ['the BF11 names in a new draft', { blank_photo: 'a', blank_frame: 'b' }],
    [
      'an unknown field',
      {
        default_photo: 'profile_100',
        default_frame: 'frame_01',
        item_id: 'PHO-000',
      },
    ],
  ])('refuses %s', (_label, payload) => {
    expect(starterSchema.safeParse(payload).success).toBe(false);
  });

  it('a version saved by BF11 (`blank_photo` / `blank_frame`) reads with the GDD names', () => {
    const stored = { blank_photo: 'grey_photo', blank_frame: 'plain_frame' };
    expect(upgradeStoredStarter(stored)).toEqual({
      default_photo: 'grey_photo',
      default_frame: 'plain_frame',
    });
    expect(
      starterSchema.safeParse(upgradeStored('starter', stored)).success,
    ).toBe(true);
    // A current payload is left as it is.
    expect(upgradeStoredStarter(STARTER_DEFAULTS)).toBe(STARTER_DEFAULTS);
  });

  it('reads map the keys for the profile / friend-card (snake) and Garage (camel) shapes', () => {
    const cfg = { default_photo: 'a', default_frame: 'b' };
    expect(blankArtView(cfg)).toEqual({ photo: 'a', photo_frame: 'b' });
    expect(garageBlankArtView(cfg)).toEqual({ photo: 'a', photoFrame: 'b' });
  });

  describe('starterArt: the reads never fail over a placeholder', () => {
    it('the active payload', async () => {
      const cfg = { default_photo: 'x1', default_frame: 'y1' };
      await expect(
        starterArt({ get: jest.fn().mockResolvedValue(cfg) }),
      ).resolves.toEqual(cfg);
    });

    it('a BF11-named payload', async () => {
      await expect(
        starterArt({
          get: jest
            .fn()
            .mockResolvedValue({ blank_photo: 'x1', blank_frame: 'y1' }),
        }),
      ).resolves.toEqual({ default_photo: 'x1', default_frame: 'y1' });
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

  describe('migration 20261126160000-m26cStarterDefaults', () => {
    it.each([
      ['BF11 names', { blank_photo: 'grey_photo', blank_frame: 'plain_frame' }],
      [
        'GDD names',
        { default_photo: 'grey_photo', default_frame: 'plain_frame' },
      ],
    ])('moves the BF11 temporary art (%s) to the final art', (_l, payload) => {
      expect(migration.upgrade(payload)).toEqual({
        default_photo: 'profile_100',
        default_frame: 'frame_01',
      });
    });

    it.each([
      [
        'art Live Ops picked',
        { default_photo: 'my_photo', default_frame: 'plain_frame' },
      ],
      [
        'already final',
        { default_photo: 'profile_100', default_frame: 'frame_01' },
      ],
      ['no payload', null],
    ])('leaves %s alone', (_l, payload) => {
      expect(migration.upgrade(payload)).toBeNull();
    });
  });
});
