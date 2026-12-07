import { PLATE_TIERS_DEFAULTS } from '@/modules/config/keys/plate-tiers.schema';
import { RemoteConfigService } from '../config/config.service';
import { catalogItem } from '../catalog/catalog.data';
import { GarageEquipService } from './garage-equip.service';

/**
 * BF11 (Garage System › Starter Loadout + Equip Slots, GDD 2026-11-24): `GET /inventory/user/loadout` carries the admin
 * default blank image for an empty Photo / Photo Frame (`blankArt` art keys). The identity slots stay null (empty) and
 * an owned asset 0 stays a real item; the placeholder is never an item, an owned row or a car slot.
 */
const USER = '507f1f77bcf86cd799439011';
const id = (code: string) => catalogItem(code)!.assetId!;

function make(doc: Record<string, unknown>, starter?: jest.Mock) {
  const full = {
    userId: USER,
    eqpGlobalSkin: 0,
    eqpCar: 0,
    eqpNameFrame: id('NFR-S01'),
    eqpTitle: id('TTL-S01'),
    ownCarSkins: [{ assetId: 0 }],
    ownNameFrames: [{ assetId: id('NFR-S01') }],
    ownTitles: [{ assetId: id('TTL-S01') }],
    ownPlateNumbers: [{ assetId: 4235 }],
    ...doc,
  };
  const inventory = {
    findByUserIdMongoDoc: jest.fn().mockResolvedValue(full),
    findStickerLoadout: jest
      .fn()
      .mockResolvedValue({ data: { owned: [], equipped: [] } }),
    plateTierConfig: jest.fn().mockResolvedValue(PLATE_TIERS_DEFAULTS),
  };
  const moduleRef = starter
    ? {
        get: jest.fn((token: unknown) => {
          if (token !== RemoteConfigService) throw new Error('unknown');
          return { get: starter };
        }),
      }
    : undefined;
  const svc = new GarageEquipService(
    inventory as never,
    { findByUserId: jest.fn().mockResolvedValue({ data: [] }) } as never,
    {
      getParentAssetId: jest.fn().mockResolvedValue(0),
      fetchFullDocs: jest.fn().mockResolvedValue(new Map()),
    } as never,
    {} as never,
    { isActive: jest.fn().mockResolvedValue(false) } as never,
    moduleRef as never,
  );
  return svc;
}

describe('BF11 Garage loadout blank art', () => {
  it('no photo / frame: the slots read as PHO-S01 / PFR-S01 (BF35, never empty) and the loadout carries their art keys', async () => {
    const { data } = await make({}).loadout(USER);
    expect(data.identity.photo).toBe(id('PHO-S01'));
    expect(data.identity.photoFrame).toBe(id('PFR-S01'));
    expect(data.blankArt).toEqual({
      photo: 'profile_100',
      photoFrame: 'frame_01',
    });
    // the starter name frame / title are the real equipped items (NFR-S01 / TTL-S01), not placeholders
    expect(data.identity.nameFrame).toBe(id('NFR-S01'));
    expect(data.identity.title).toBe(id('TTL-S01'));
  });

  it('an owned photo 0 / frame 0 stays a real item', async () => {
    const { data } = await make({ eqpAvatar: 0, eqpAvatarFrame: 0 }).loadout(
      USER,
    );
    expect([data.identity.photo, data.identity.photoFrame]).toEqual([0, 0]);
  });

  it('the admin config is what the loadout sends', async () => {
    const starter = jest.fn().mockResolvedValue({
      default_photo: 'profile_100_v2',
      default_frame: 'frame_01_v2',
    });
    const { data } = await make({}, starter).loadout(USER);
    expect(starter).toHaveBeenCalledWith('starter');
    expect(data.blankArt).toEqual({
      photo: 'profile_100_v2',
      photoFrame: 'frame_01_v2',
    });
  });

  it('config down → the defaults, the loadout still loads', async () => {
    const starter = jest.fn().mockRejectedValue(new Error('redis down'));
    const { data } = await make({}, starter).loadout(USER);
    expect(data.blankArt).toEqual({
      photo: 'profile_100',
      photoFrame: 'frame_01',
    });
  });
});
