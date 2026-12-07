import { PLATE_TIERS_DEFAULTS } from '@/modules/config/keys/plate-tiers.schema';
import { GarageEquipService, ZONE_LOCATION } from './garage-equip.service';
import { isVipOnlyItem } from './vip-items';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { DecalLocation } from '../car-config/schema/car-config.schema';
import { catalogItem } from '../catalog/catalog.data';

const USER = '507f1f77bcf86cd799439011';
const id = (code: string) => catalogItem(code)!.assetId!;

function make(over: { vip?: boolean; doc?: Record<string, unknown> } = {}) {
  const doc = {
    userId: USER,
    eqpGlobalSkin: 0,
    eqpCar: 0,
    eqpNameFrame: id('NFR-S01'),
    eqpTitle: id('TTL-S01'),
    ownCarSkins: [{ assetId: 0 }, { assetId: 1 }],
    ownRims: [{ assetId: 3 }],
    ownNameFrames: [{ assetId: id('NFR-S01') }, { assetId: id('NFR-023') }],
    ownTitles: [{ assetId: id('TTL-S01') }],
    ownPlateNumbers: [{ assetId: 4235 }],
    ...over.doc,
  };
  const inventory = {
    findByUserIdMongoDoc: jest.fn().mockResolvedValue(doc),
    updateByUserId: jest.fn().mockResolvedValue({}),
    saveIdentity: jest.fn().mockResolvedValue(undefined),
    saveStickerSlots: jest.fn().mockResolvedValue(undefined),
    findStickerLoadout: jest.fn().mockResolvedValue({
      data: { owned: ['STK-S01', 'STK-S02', 'STK-S03'], equipped: [] },
    }),
    plateTierConfig: jest.fn().mockResolvedValue(PLATE_TIERS_DEFAULTS),
  };
  const carConfigs = {
    findByUserId: jest.fn().mockResolvedValue({ data: [] }),
    updateByCarAssetId: jest.fn().mockResolvedValue({ status: true }),
  };
  const assetData = {
    getParentAssetId: jest.fn().mockResolvedValue(0),
    fetchFullDocs: jest.fn().mockResolvedValue(new Map()),
  };
  const cars = { findByAssetId: jest.fn().mockResolvedValue({ data: {} }) };
  const vip = { isActive: jest.fn().mockResolvedValue(Boolean(over.vip)) };
  const svc = new GarageEquipService(
    inventory as never,
    carConfigs as never,
    assetData as never,
    cars as never,
    vip as never,
  );
  return { svc, inventory, carConfigs, vip, doc, assetData };
}

describe('GarageEquipService (M16)', () => {
  it('equips a per-car item on the selected car through the car-config path', async () => {
    const { svc, carConfigs } = make();
    await svc.equip(USER, { slot: 'rims', assetId: 3 });
    expect(carConfigs.updateByCarAssetId).toHaveBeenCalledWith(USER, 0, {
      eqpCarSkins: 0,
      eqpRims: 3,
    });
  });

  it('refuses an unowned item (no buying in the Garage)', async () => {
    const { svc } = make();
    await expect(
      svc.equip(USER, { slot: 'rims', assetId: 6 }),
    ).rejects.toMatchObject({ response: { code: 'GARAGE_NOT_OWNED' } });
  });

  it('equip-all applies to every owned car, refuses Decals and Plate', async () => {
    const { svc, carConfigs } = make();
    const res = await svc.equipAllCars(USER, { slot: 'rims', assetId: 3 });
    expect(res.cars).toBe(2);
    expect(carConfigs.updateByCarAssetId).toHaveBeenCalledTimes(2);
    for (const slot of ['decal', 'plate'] as const) {
      await expect(
        svc.equipAllCars(USER, { slot, assetId: 1 }),
      ).rejects.toMatchObject({ response: { code: 'EQUIP_ALL_NOT_ALLOWED' } });
    }
  });

  it('the default plate equips as the empty slot (null, shows 4235)', async () => {
    const { svc, carConfigs } = make();
    await svc.equip(USER, { slot: 'plate', assetId: 4235 });
    expect(carConfigs.updateByCarAssetId).toHaveBeenCalledWith(USER, 0, {
      eqpCarSkins: 0,
      eqpPlateNumber: null,
    });
    await svc.equip(USER, { slot: 'plate', assetId: null });
    expect(carConfigs.updateByCarAssetId).toHaveBeenLastCalledWith(USER, 0, {
      eqpCarSkins: 0,
      eqpPlateNumber: null,
    });
  });

  it('a plate whose asset id is 0 equips and reads back as itself (not the default)', async () => {
    const { svc, carConfigs } = make({
      doc: {
        ownPlateNumbers: [{ assetId: 4235 }, { assetId: 0, country: 'UAE' }],
      },
    });
    await svc.equip(USER, { slot: 'plate', assetId: 0 });
    expect(carConfigs.updateByCarAssetId).toHaveBeenCalledWith(USER, 0, {
      eqpCarSkins: 0,
      eqpPlateNumber: 0,
    });
    carConfigs.findByUserId.mockResolvedValue({
      data: [{ carAssetId: 0, skinAssetId: 0, eqpPlateNumber: 0 }],
    });
    const { data } = await svc.loadout(USER);
    const car0 = data.cars.find((c) => c.carSkinAssetId === 0)!;
    // no catalog name: the display is the id, "0" (a 1-digit number = Crown)
    expect(car0.plate).toMatchObject({
      assetId: 0,
      isDefault: false,
      display: '0',
      tier: 'Crown',
    });
    // an empty slot (null) still shows the default plate
    carConfigs.findByUserId.mockResolvedValue({
      data: [{ carAssetId: 0, skinAssetId: 0, eqpPlateNumber: null }],
    });
    const again = await svc.loadout(USER);
    expect(
      again.data.cars.find((c) => c.carSkinAssetId === 0)!.plate,
    ).toMatchObject({
      assetId: 4235,
      isDefault: true,
      tier: 'Default',
    });
  });

  it('the plate tag is worked out by the server from the plate_tiers lists (Number Plate #29)', async () => {
    const { svc, carConfigs, inventory, assetData } = make({
      doc: {
        ownPlateNumbers: [{ assetId: 4235 }, { assetId: 77, country: 'KSA' }],
      },
    });
    assetData.fetchFullDocs.mockResolvedValue(
      new Map([
        [
          `${AssetType.NUMBER_PLATE_NUMBER}:77`,
          { assetName: { en: 'B 1971' } },
        ],
      ]),
    );
    carConfigs.findByUserId.mockResolvedValue({
      data: [{ carAssetId: 0, skinAssetId: 0, eqpPlateNumber: 77 }],
    });
    const plate = async () =>
      (await svc.loadout(USER)).data.cars.find((c) => c.carSkinAssetId === 0)!
        .plate;
    expect(await plate()).toMatchObject({
      display: 'B 1971',
      tier: 'Heritage',
    });
    // a live-ops edit of the lists changes the tag, no client update
    inventory.plateTierConfig.mockResolvedValue({
      ...PLATE_TIERS_DEFAULTS,
      crown: { ...PLATE_TIERS_DEFAULTS.crown, headline: ['B 1971'] },
    });
    expect((await plate()).tier).toBe('Crown');
  });

  it("selectedPlate: the plate on the selected car, as that Captain's Garage shows it (Profile #7)", async () => {
    const { svc, carConfigs, assetData, doc } = make({
      doc: {
        eqpGlobalSkin: 1,
        ownPlateNumbers: [{ assetId: 4235 }, { assetId: 77, country: 'KSA' }],
      },
    });
    assetData.fetchFullDocs.mockResolvedValue(
      new Map([
        [
          `${AssetType.NUMBER_PLATE_NUMBER}:77`,
          { assetName: { en: 'B 1971' } },
        ],
      ]),
    );
    carConfigs.findByUserId.mockResolvedValue({
      data: [
        { carAssetId: 0, skinAssetId: 0, eqpPlateNumber: null },
        { carAssetId: 0, skinAssetId: 1, eqpPlateNumber: 77 },
      ],
    });
    expect(await svc.selectedPlate(USER, doc as never)).toMatchObject({
      assetId: 77,
      isDefault: false,
      display: 'B 1971',
      country: 'KSA',
    });
    // another skin of the same car with no plate: the shared default
    expect(
      await svc.selectedPlate(USER, { ...doc, eqpGlobalSkin: 0 } as never),
    ).toMatchObject({ assetId: 4235, isDefault: true });
    // no car selected / no inventory: none
    expect(
      await svc.selectedPlate(USER, { ...doc, eqpGlobalSkin: null } as never),
    ).toBeNull();
    expect(await svc.selectedPlate(USER, null)).toBeNull();
  });

  it('an unowned plate 0 is refused like any other', async () => {
    const { svc } = make();
    await expect(
      svc.equip(USER, { slot: 'plate', assetId: 0 }),
    ).rejects.toMatchObject({ response: { code: 'GARAGE_NOT_OWNED' } });
  });

  it('stickers: a 6th is refused, duplicates and unowned codes too', async () => {
    const { svc, inventory } = make();
    await expect(
      svc.setStickers(USER, ['a', 'b', 'c', 'd', 'e', 'f']),
    ).rejects.toMatchObject({ response: { code: 'STICKER_SLOTS_FULL' } });
    await expect(
      svc.setStickers(USER, ['STK-S01', 'STK-S01']),
    ).rejects.toMatchObject({ response: { code: 'STICKER_DUPLICATE' } });
    await expect(svc.setStickers(USER, ['STK-S09'])).rejects.toMatchObject({
      response: { code: 'STICKER_NOT_OWNED' },
    });
    await svc.setStickers(USER, ['STK-S03', 'STK-S01']);
    expect(inventory.saveStickerSlots).toHaveBeenCalledWith(USER, [
      'STK-S03',
      'STK-S01',
      null,
      null,
      null,
    ]);
  });

  it('VIP Name Frame: refused without VIP; with VIP it remembers the item it replaced', async () => {
    const vipFrame = id('NFR-023');
    expect(isVipOnlyItem(AssetType.NAME_FRAME, vipFrame)).toBe(true);
    expect(isVipOnlyItem(AssetType.NAME_FRAME, id('NFR-S01'))).toBe(false);

    const off = make();
    await expect(
      off.svc.equip(USER, { slot: 'nameFrame', assetId: vipFrame }),
    ).rejects.toMatchObject({ response: { code: 'VIP_REQUIRED' } });

    const on = make({ vip: true });
    await on.svc.equip(USER, { slot: 'nameFrame', assetId: vipFrame });
    expect(on.inventory.saveIdentity).toHaveBeenCalledWith(USER, {
      'vipRevert.nameFrame': id('NFR-S01'),
    });
    expect(on.inventory.updateByUserId).toHaveBeenCalledWith(USER, {
      equipped_nameFrame: vipFrame,
    });
  });

  it('lapse: a VIP item equipped without VIP reverts to the starter when nothing was saved', async () => {
    const { svc, inventory, doc } = make({
      doc: { eqpNameFrame: id('NFR-023') },
    });
    expect(await svc.revertVipLapse(USER, doc as never)).toBe(true);
    expect(inventory.saveIdentity).toHaveBeenCalledWith(USER, {
      eqpNameFrame: id('NFR-S01'),
      'vipRevert.nameFrame': null,
    });
  });

  it('Flip (Decal System #16): saved per zone, undone by a second flip, kept on a re-save, reset for a new design', async () => {
    const { svc, carConfigs } = make({
      doc: { ownDecals: [{ assetId: 1 }, { assetId: 2 }] },
    });
    const saved = () =>
      (
        carConfigs.updateByCarAssetId.mock.calls.at(-1)![2] as {
          eqpDecals: Array<{ location: number; flipped?: boolean }>;
        }
      ).eqpDecals.find((d) => d.location === ZONE_LOCATION.sideL)!;
    const stored = (decalAssetId: number, flipped: boolean) =>
      carConfigs.findByUserId.mockResolvedValue({
        data: [
          {
            carAssetId: 0,
            skinAssetId: 0,
            eqpDecals: [
              {
                decalAssetId,
                location: ZONE_LOCATION.sideL,
                radius: 0,
                angle: 0,
                x: 0.3,
                y: 0.6,
                scale: 1.2,
                flipped,
              },
            ],
          },
        ],
      });

    stored(1, false);
    await svc.setDecal(USER, {
      zone: 'sideL',
      decalAssetId: 1,
      x: 0.3,
      y: 0.6,
      scale: 1.2,
      flipped: true,
    });
    expect(saved()).toMatchObject({
      flipped: true,
      x: 0.3,
      y: 0.6,
      scale: 1.2,
    });

    stored(1, true);
    await svc.setDecal(USER, {
      zone: 'sideL',
      decalAssetId: 1,
      x: 0.4,
      y: 0.6,
      scale: 1.2,
    });
    expect(saved().flipped).toBe(true); // moved without the field: the flip stays

    await svc.setDecal(USER, {
      zone: 'sideL',
      decalAssetId: 1,
      x: 0.4,
      y: 0.6,
      scale: 1.2,
      flipped: false,
    });
    expect(saved().flipped).toBe(false); // flipped again = undone

    await svc.setDecal(USER, { zone: 'sideL', decalAssetId: 2 });
    expect(saved().flipped).toBe(false); // another design starts unflipped

    const { data } = await svc.loadout(USER);
    expect(data.cars[0].decals[0]).toMatchObject({
      zone: 'sideL',
      flipped: true,
    });
  });

  describe('BF35: Photo / Photo Frame are never empty (Equip Slots, GDD 2026-12-02)', () => {
    it.each(['photo', 'photoFrame'] as const)(
      '%s can not be emptied: the starter item is the way back',
      async (slot) => {
        const { svc, inventory } = make();
        await expect(
          svc.equip(USER, { slot, assetId: null }),
        ).rejects.toMatchObject({
          response: { code: 'GARAGE_SLOT_REQUIRED' },
        });
        expect(inventory.saveIdentity).not.toHaveBeenCalled();
      },
    );

    it('equipping PHO-S01 / PFR-S01 (901) goes through the owned check like any item', async () => {
      const { svc, inventory } = make();
      await svc.equip(USER, { slot: 'photo', assetId: 901 });
      await svc.equip(USER, { slot: 'photoFrame', assetId: 901 });
      expect(inventory.updateByUserId).toHaveBeenCalledWith(USER, {
        equipped_avatar: 901,
      });
      expect(inventory.updateByUserId).toHaveBeenCalledWith(USER, {
        equipped_avatarFrame: 901,
      });
    });
  });

  describe('BF9: per-car asset id 0 is a real item, empty = null (sent as -1)', () => {
    const trail0 = { ownDriftTails: [{ assetId: 0 }, { assetId: 4 }] };

    it('equips an owned asset 0 (TRL-001 Sand Scratch) and reads it back as 0', async () => {
      const { svc, carConfigs } = make({ doc: trail0 });
      await svc.equip(USER, { slot: 'trail', assetId: 0 });
      expect(carConfigs.updateByCarAssetId).toHaveBeenCalledWith(USER, 0, {
        eqpCarSkins: 0,
        eqpDriftTail: 0,
      });
      carConfigs.findByUserId.mockResolvedValue({
        data: [
          {
            carAssetId: 0,
            skinAssetId: 0,
            eqpDriftTail: 0,
            slotEmptyNull: true,
          },
        ],
      });
      const { data } = await svc.loadout(USER);
      const car0 = data.cars.find((c) => c.carSkinAssetId === 0)!;
      expect(car0.trail).toBe(0);
      expect(car0.underglow).toBe(-1);
    });

    it('unequip stores null and reads back -1 (empty), not asset 0', async () => {
      const { svc, carConfigs } = make({ doc: trail0 });
      await svc.equip(USER, { slot: 'trail', assetId: null });
      expect(carConfigs.updateByCarAssetId).toHaveBeenCalledWith(USER, 0, {
        eqpCarSkins: 0,
        eqpDriftTail: null,
      });
      carConfigs.findByUserId.mockResolvedValue({
        data: [{ carAssetId: 0, skinAssetId: 0, eqpDriftTail: null }],
      });
      const { data } = await svc.loadout(USER);
      expect(data.cars.find((c) => c.carSkinAssetId === 0)!.trail).toBe(-1);
    });

    it('an older build sending 0 for "empty" (asset 0 not owned) empties the slot', async () => {
      const { svc, carConfigs } = make();
      await svc.equip(USER, { slot: 'underglow', assetId: 0 });
      expect(carConfigs.updateByCarAssetId).toHaveBeenCalledWith(USER, 0, {
        eqpCarSkins: 0,
        eqpUnderglow: null,
      });
    });

    it('equip-all with null empties the slot on every car', async () => {
      const { svc, carConfigs } = make({ doc: trail0 });
      await svc.equipAllCars(USER, { slot: 'trail', assetId: null });
      expect(carConfigs.updateByCarAssetId).toHaveBeenCalledTimes(2);
      for (const call of carConfigs.updateByCarAssetId.mock.calls) {
        expect(call[2]).toMatchObject({ eqpDriftTail: null });
      }
      await svc.equipAllCars(USER, { slot: 'trail', assetId: 0 });
      expect(carConfigs.updateByCarAssetId).toHaveBeenLastCalledWith(USER, 0, {
        eqpCarSkins: 1,
        eqpDriftTail: 0,
      });
    });

    it('a pre-BF9 row (0 = empty, no mark) reads its 0s as empty, owned asset 0 or not', async () => {
      const { svc, carConfigs } = make({
        doc: { ownUnderglows: [{ assetId: 0 }] },
      });
      carConfigs.findByUserId.mockResolvedValue({
        data: [
          {
            carAssetId: 0,
            skinAssetId: 0,
            eqpRims: 3,
            eqpDriftTail: 0,
            eqpUnderglow: 0,
            defaultConfig: { eqpRims: 0, eqpDriftTail: 0 },
          },
        ],
      });
      const { data } = await svc.loadout(USER);
      const car0 = data.cars.find((c) => c.carSkinAssetId === 0)!;
      expect(car0).toMatchObject({ rims: 3, trail: -1, underglow: -1 });
      expect(car0.kit).toMatchObject({ rims: -1, trail: -1, horn: -1 });
      // a car with no config row: every slot empty
      const car1 = data.cars.find((c) => c.carSkinAssetId === 1)!;
      expect(car1).toMatchObject({ rims: -1, trail: -1, plateDeco: -1 });
    });

    it('reset to factory brings back a kit item with asset id 0 and empties null kit slots', async () => {
      const { svc, carConfigs } = make({ doc: trail0 });
      carConfigs.findByUserId.mockResolvedValue({
        data: [
          {
            carAssetId: 0,
            skinAssetId: 0,
            eqpDriftTail: 4,
            eqpRims: 3,
            defaultConfig: { eqpDriftTail: 0, eqpRims: null, eqpDecals: [] },
            slotEmptyNull: true,
          },
        ],
      });
      await svc.restoreKit(USER, 0);
      expect(carConfigs.updateByCarAssetId).toHaveBeenCalledWith(
        USER,
        0,
        expect.objectContaining({
          eqpCarSkins: 0,
          eqpDriftTail: 0,
          eqpRims: null,
          eqpUnderglow: null,
          eqpHornSound: null,
          eqpDecals: [],
        }),
      );
    });
  });

  it('decal zones map onto the stored sides (no Top zone)', () => {
    expect(ZONE_LOCATION).toEqual({
      front: DecalLocation.FRONT,
      back: DecalLocation.REAR,
      sideL: DecalLocation.LEFT,
      sideR: DecalLocation.RIGHT,
    });
  });
});
