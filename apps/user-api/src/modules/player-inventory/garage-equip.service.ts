import { plateTag } from './plate-tier';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { RemoteConfigService } from '../config/config.service';
import { garageBlankArtView, starterArt } from '../config/keys/starter.schema';
import { PlayerInventoryService } from './player-inventory.service';
import { VipStatusService } from './vip-status.service';
import { CarConfigService } from '../car-config/car-config.service';
import { AssetDataService } from '../assetData/assetData.service';
import { CarService } from '../car/car.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import {
  CarConfig,
  DecalLocation,
  EquippedDecal,
} from '../car-config/schema/car-config.schema';
import { UpdateUserCarConfigDto } from '../car-config/dto/create-car-config.dto';
import {
  CATALOG,
  DEFAULT_PLATE_ASSET_ID,
  catalogItem,
  catalogItemByRef,
} from '../catalog/catalog.data';
import { STICKER_SLOTS } from './starter-loadout';
import { isVipOnlyItem } from './vip-items';
import {
  frameOrStarter,
  photoOrStarter,
} from '@/modules/catalog/starter-identity';
import {
  isPreBf9Row,
  readSlot,
  slotForClient,
  type PerCarSlotField,
} from '../car-config/utils/slot-empty.util';
import {
  DecalZone,
  GarageCarSlot,
  GarageDecalDto,
  GarageEquipAllDto,
  GarageEquipDto,
  GarageIdentitySlot,
  GARAGE_CAR_SLOTS,
  GARAGE_IDENTITY_SLOTS,
} from './dto/garage-equip.dto';
import type { MongoEntity } from '@/types/common.type';
import type { PlayerInventory } from './schema/player-inventory.schema';
import type {
  GarageCarLoadoutRes,
  GarageDecalRes,
  GarageLoadoutRes,
  GarageSlotsRes,
} from './types/player-inventory.type';

/** Error codes the Garage client branches on (M16). */
export const GARAGE_ERR = {
  NOT_OWNED: 'GARAGE_NOT_OWNED',
  CAR_NOT_OWNED: 'GARAGE_CAR_NOT_OWNED',
  SLOT_NOT_EMPTYABLE: 'GARAGE_SLOT_REQUIRED',
  EQUIP_ALL_NOT_ALLOWED: 'EQUIP_ALL_NOT_ALLOWED',
  VIP_REQUIRED: 'VIP_REQUIRED',
  STICKER_SLOTS_FULL: 'STICKER_SLOTS_FULL',
  STICKER_DUPLICATE: 'STICKER_DUPLICATE',
  STICKER_NOT_OWNED: 'STICKER_NOT_OWNED',
} as const;

/** Garage identity slot → `PATCH /inventory/user/update` key + doc field. */
const IDENTITY: Record<
  GarageIdentitySlot,
  {
    key: string;
    eqp: keyof PlayerInventory;
    type: AssetType;
    required: boolean;
  }
> = {
  character: {
    key: 'equipped_character',
    eqp: 'eqpCharacter',
    type: AssetType.CHARACTER,
    required: true,
  },
  // BF35 (Equip Slots, GDD 2026-12-02): Photo / Photo Frame are never empty;
  // the starter items PHO-S01 / PFR-S01 are the way back to the default.
  photo: {
    key: 'equipped_avatar',
    eqp: 'eqpAvatar',
    type: AssetType.PHOTO,
    required: true,
  },
  photoFrame: {
    key: 'equipped_avatarFrame',
    eqp: 'eqpAvatarFrame',
    type: AssetType.PHOTO_FRAME,
    required: true,
  },
  nameFrame: {
    key: 'equipped_nameFrame',
    eqp: 'eqpNameFrame',
    type: AssetType.NAME_FRAME,
    required: true,
  },
  title: {
    key: 'equipped_title',
    eqp: 'eqpTitle',
    type: AssetType.PLAYER_TITLE,
    required: true,
  },
};

/** Per-car slot → car-config field + owned array (Car Instance & Kit #10). */
const CAR_SLOT: Record<
  GarageCarSlot,
  {
    car: keyof UpdateUserCarConfigDto;
    own: keyof PlayerInventory;
    type: AssetType;
  }
> = {
  rims: { car: 'eqpRims', own: 'ownRims', type: AssetType.RIM },
  underglow: {
    car: 'eqpUnderglow',
    own: 'ownUnderglows',
    type: AssetType.NEON_UNDERGLOW,
  },
  exhaust: {
    car: 'eqpExhaustFx',
    own: 'ownExhaustFx',
    type: AssetType.EXHAUST_FX,
  },
  trail: {
    car: 'eqpDriftTail',
    own: 'ownDriftTails',
    type: AssetType.DRIFT_TRAIL,
  },
  plateDeco: {
    car: 'eqpPlateDecoration',
    own: 'ownPlateDecorations',
    type: AssetType.PLATE_DECORATION,
  },
  plate: {
    car: 'eqpPlateNumber',
    own: 'ownPlateNumbers',
    type: AssetType.NUMBER_PLATE_NUMBER,
  },
  engine: {
    car: 'eqpEngineSound',
    own: 'ownEngineSounds',
    type: AssetType.ENGINE_SOUND,
  },
  horn: {
    car: 'eqpHornSound',
    own: 'ownHornSounds',
    type: AssetType.HORN_SOUND,
  },
};

/** Slots 'Equip on all cars' refuses (Car Instance & Kit #11). */
const NO_EQUIP_ALL = new Set<string>(['decal', 'plate']);

/** Decal zone ↔ the stored side (legacy painter numbering). */
export const ZONE_LOCATION: Record<DecalZone, DecalLocation> = {
  front: DecalLocation.FRONT,
  back: DecalLocation.REAR,
  sideL: DecalLocation.LEFT,
  sideR: DecalLocation.RIGHT,
};
const LOCATION_ZONE = new Map<DecalLocation, DecalZone>(
  Object.entries(ZONE_LOCATION).map(([zone, loc]) => [loc, zone as DecalZone]),
);

/** Starter identity items a lapsed VIP slot falls back to (Garage starter). */
const STARTER_IDENTITY: Partial<Record<GarageIdentitySlot, number | null>> = {
  nameFrame: catalogItem('NFR-S01')?.assetId ?? null,
  title: catalogItem('TTL-S01')?.assetId ?? null,
};

/**
 * Garage equip (M16 · INV-01…04, Garage #10–14, Car Instance & Kit #8–12,
 * Decal System, Number Plate #2–3, Equip Slots). Every change is instant and
 * server-side; the client only previews. Equips go through the existing
 * validated paths (`PlayerInventoryService.updateByUserId`,
 * `CarConfigService.updateByCarAssetId`), so ownership, car binding and the
 * plate move (one plate on one car) are enforced in one place. No buying here
 * (Garage #10): an unowned item is refused.
 */
@Injectable()
export class GarageEquipService {
  private readonly logger = new Logger(GarageEquipService.name);

  constructor(
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly inventory: PlayerInventoryService,
    @Inject(forwardRef(() => CarConfigService))
    private readonly carConfigs: CarConfigService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetData: AssetDataService,
    @Inject(forwardRef(() => CarService))
    private readonly cars: CarService,
    private readonly vip: VipStatusService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  /** BF11: the `starter` placeholder art (defaults when config can't be read). */
  private starterConfig() {
    let config: RemoteConfigService | null = null;
    try {
      config =
        this.moduleRef?.get(RemoteConfigService, { strict: false }) ?? null;
    } catch {
      config = null;
    }
    return starterArt(config);
  }

  // ------------------------------------------------------------------ read

  /**
   * `GET /inventory/user/loadout`: the selected car, identity slots, every
   * owned car's loadout (+ factory kit), the sticker slots and VIP state.
   * A lapsed VIP item reverts here first (Garage #8).
   */
  async loadout(userId: string): Promise<{ data: GarageLoadoutRes }> {
    const vipActive = await this.vip.isActive(userId);
    let doc = await this.inventory.findByUserIdMongoDoc(userId);
    if (!vipActive && (await this.revertVipLapse(userId, doc))) {
      doc = await this.inventory.findByUserIdMongoDoc(userId);
    }
    const configs = (await this.carConfigs.findByUserId(userId)).data;
    return { data: await this.toLoadout(doc, configs, vipActive) };
  }

  // ------------------------------------------------------------------ equip

  /** `PATCH /inventory/user/equip`: one slot, instant, no confirmation. */
  async equip(userId: string, dto: GarageEquipDto) {
    const { slot, assetId } = dto;
    if ((GARAGE_IDENTITY_SLOTS as readonly string[]).includes(slot)) {
      await this.equipIdentity(userId, slot as GarageIdentitySlot, assetId);
    } else if (slot === 'car') {
      if (assetId === null) {
        throw new BadRequestException({
          code: GARAGE_ERR.SLOT_NOT_EMPTYABLE,
          message: 'Pick a car.',
        });
      }
      await this.selectCar(userId, assetId);
    } else if ((GARAGE_CAR_SLOTS as readonly string[]).includes(slot)) {
      const doc = await this.inventory.findByUserIdMongoDoc(userId);
      const skin = this.carOf(doc, dto.carSkinAssetId);
      await this.equipOnCar(userId, doc, skin, slot as GarageCarSlot, assetId);
    } else {
      throw new BadRequestException({
        code: 'GARAGE_SLOT_INVALID',
        message: `Use PUT /inventory/user/decal for ${slot}.`,
      });
    }
    return this.loadout(userId);
  }

  /**
   * `PATCH /inventory/user/equip-all-cars`: the item on every owned car in
   * one tap, no confirmation (Car Instance & Kit #11). Refused for Decals
   * (per car only) and the Plate Number (one car at a time).
   */
  async equipAllCars(userId: string, dto: GarageEquipAllDto) {
    const { slot, assetId } = dto;
    if (
      NO_EQUIP_ALL.has(slot) ||
      !(GARAGE_CAR_SLOTS as readonly string[]).includes(slot)
    ) {
      throw new BadRequestException({
        code: GARAGE_ERR.EQUIP_ALL_NOT_ALLOWED,
        message:
          slot === 'decal'
            ? 'Decals are placed per car.'
            : slot === 'plate'
              ? 'A plate goes on one car at a time.'
              : `${slot} is not a car accessory.`,
      });
    }
    const doc = await this.inventory.findByUserIdMongoDoc(userId);
    const skins = (doc.ownCarSkins ?? []).map((s) => s.assetId);
    for (const skin of skins) {
      await this.equipOnCar(
        userId,
        doc,
        skin,
        slot as GarageCarSlot,
        assetId ?? null,
      );
    }
    const res = await this.loadout(userId);
    return { ...res, cars: skins.length };
  }

  /** `PUT /inventory/user/decal`: place / move / scale / clear one zone. */
  async setDecal(userId: string, dto: GarageDecalDto) {
    const doc = await this.inventory.findByUserIdMongoDoc(userId);
    const skin = this.carOf(doc, dto.carSkinAssetId);
    const carAssetId = await this.carModelOf(skin);
    const config = await this.configOf(userId, carAssetId, skin);
    const location = ZONE_LOCATION[dto.zone];
    const current = (config?.eqpDecals ?? []).filter(
      (d) => d.location !== location,
    );

    if (dto.decalAssetId !== null && dto.decalAssetId !== undefined) {
      if (!this.owns(doc, 'ownDecals', dto.decalAssetId)) {
        throw this.notOwned(AssetType.DECAL, dto.decalAssetId);
      }
      const prev = (config?.eqpDecals ?? []).find(
        (d) => d.location === location,
      );
      const scale = dto.scale ?? 1;
      const base = await this.zoneRadius(carAssetId, location, prev);
      // Decal System #16: Flip is saved per zone; a new design starts unflipped
      const flipped =
        dto.flipped ??
        (prev?.decalAssetId === dto.decalAssetId
          ? (prev?.flipped ?? prev.radius < 0)
          : false);
      const size = base > 0 ? Math.round(base * scale * 1000) / 1000 : 0;
      current.push({
        decalAssetId: dto.decalAssetId,
        location,
        // the legacy painters read a mirrored decal from a negative radius
        radius: flipped ? -size : size,
        angle: dto.angle ?? prev?.angle ?? 0,
        x: dto.x ?? 0.5,
        y: dto.y ?? 0.5,
        scale,
        flipped,
      });
    }

    current.sort((a, b) => a.location - b.location);
    await this.carConfigs.updateByCarAssetId(userId, carAssetId, {
      eqpCarSkins: skin,
      eqpDecals: current,
    });
    return this.loadout(userId);
  }

  /**
   * `PUT /inventory/user/stickers`: the 5 slots in order (add / remove /
   * reorder). Owned codes only, no duplicates; a 6th is refused.
   */
  async setStickers(userId: string, codes: string[]) {
    if (codes.length > STICKER_SLOTS) {
      throw new ConflictException({
        code: GARAGE_ERR.STICKER_SLOTS_FULL,
        message: 'Remove one first.',
      });
    }
    if (new Set(codes).size !== codes.length) {
      throw new BadRequestException({
        code: GARAGE_ERR.STICKER_DUPLICATE,
        message: 'A sticker can be in use only once.',
      });
    }
    const owned = new Set(
      (await this.inventory.findStickerLoadout(userId)).data.owned,
    );
    const missing = codes.find((code) => !owned.has(code));
    if (missing) {
      throw new BadRequestException({
        code: GARAGE_ERR.STICKER_NOT_OWNED,
        message: `Sticker ${missing} is not owned.`,
      });
    }
    const slots: (string | null)[] = Array.from(
      { length: STICKER_SLOTS },
      (_, i) => codes[i] ?? null,
    );
    await this.inventory.saveStickerSlots(userId, slots);
    return this.inventory.findStickerLoadout(userId);
  }

  /**
   * `POST /inventory/user/restore-kit`: one free tap returns the car to its
   * store-preview state (Car Instance & Kit #8): the factory kit slots and
   * decals come back. The plate is not part of a kit (#9) and stays. A kit
   * slot is empty when null (BF9); a kit item with asset id 0 comes back.
   */
  async restoreKit(userId: string, carSkinAssetId?: number) {
    const doc = await this.inventory.findByUserIdMongoDoc(userId);
    const skin = this.carOf(doc, carSkinAssetId);
    const carAssetId = await this.carModelOf(skin);
    const config = await this.configOf(userId, carAssetId, skin);
    const kit = (config?.defaultConfig ?? {}) as Partial<CarConfig>;
    const patch: UpdateUserCarConfigDto = { eqpCarSkins: skin };
    for (const slot of GARAGE_CAR_SLOTS) {
      if (slot === 'plate') continue;
      const { car, own } = CAR_SLOT[slot];
      const id = readSlot(
        kit,
        car as PerCarSlotField,
        doc,
        isPreBf9Row(config),
      );
      (patch as Record<string, unknown>)[car] =
        id !== null && this.owns(doc, own, id) ? id : null;
    }
    patch.eqpDecals = (kit.eqpDecals ?? []).filter((d) =>
      this.owns(doc, 'ownDecals', d.decalAssetId),
    );
    await this.carConfigs.updateByCarAssetId(userId, carAssetId, patch);
    return this.loadout(userId);
  }

  // ------------------------------------------------------------------ helpers

  private async equipIdentity(
    userId: string,
    slot: GarageIdentitySlot,
    assetId: number | null,
  ) {
    const def = IDENTITY[slot];
    const doc = await this.inventory.findByUserIdMongoDoc(userId);

    if (assetId === null) {
      if (def.required) {
        throw new BadRequestException({
          code: GARAGE_ERR.SLOT_NOT_EMPTYABLE,
          message: `${slot} can't be empty.`,
        });
      }
      await this.inventory.saveIdentity(userId, { [def.eqp]: null });
      return;
    }

    if (isVipOnlyItem(def.type, assetId)) {
      if (!(await this.vip.isActive(userId))) {
        throw new ForbiddenException({
          code: GARAGE_ERR.VIP_REQUIRED,
          message: 'Equips only while VIP is active.',
        });
      }
      const current = doc[def.eqp] as number | null | undefined;
      if (current != null && !isVipOnlyItem(def.type, current)) {
        await this.inventory.saveIdentity(userId, {
          [`vipRevert.${slot}`]: current,
        });
      }
    }

    await this.inventory.updateByUserId(userId, {
      [def.key]: assetId,
    });
  }

  /** The car raced in every Auto and Custom Room (Room R34): server state. */
  private async selectCar(userId: string, carSkinAssetId: number) {
    const doc = await this.inventory.findByUserIdMongoDoc(userId);
    this.carOf(doc, carSkinAssetId);
    await this.inventory.updateByUserId(userId, {
      equipped_globalSkin: carSkinAssetId,
    });
  }

  private async equipOnCar(
    userId: string,
    doc: MongoEntity<PlayerInventory>,
    skin: number,
    slot: GarageCarSlot,
    assetId: number | null,
  ) {
    const def = CAR_SLOT[slot];
    // null empties a slot (no plate: the shared default 4235 shows). Asset
    // id 0 is a real item on every slot (plates since M16, the rest since
    // BF9). An older build empties a per-car slot with 0: a 0 the player
    // does not own is that.
    const plate = slot === 'plate';
    let id: number | null =
      plate && assetId === DEFAULT_PLATE_ASSET_ID ? null : assetId;
    if (id !== null && id < 0) id = null;
    if (!plate && id === 0 && !this.owns(doc, def.own, 0)) id = null;
    if (id !== null && !this.owns(doc, def.own, id)) {
      throw this.notOwned(def.type, id);
    }
    const carAssetId = await this.carModelOf(skin);
    await this.carConfigs.updateByCarAssetId(userId, carAssetId, {
      eqpCarSkins: skin,
      [def.car]: id,
    });
  }

  /**
   * BF53 · TC-387 (Garage #8, Subscriptions #9): every read that shows the
   * Captain's identity (the Profile, which the Lobby chip reads) applies a
   * VIP lapse first, as the Garage loadout does: a VIP-only Name Frame /
   * Title equipped while VIP is not active reverts. Asks the VIP status only
   * when such an item is equipped. Returns the doc to show (re-read after a
   * revert).
   */
  async applyVipLapse(
    userId: string,
    doc: MongoEntity<PlayerInventory> | null,
  ): Promise<MongoEntity<PlayerInventory> | null> {
    if (!doc) return doc;
    const vipEquipped = (['nameFrame', 'title'] as const).some((slot) => {
      const def = IDENTITY[slot];
      const current = doc[def.eqp] as number | null | undefined;
      return current != null && isVipOnlyItem(def.type, current);
    });
    if (!vipEquipped || (await this.vip.isActive(userId))) return doc;
    if (!(await this.revertVipLapse(userId, doc))) return doc;
    return this.inventory.findByUserIdMongoDoc(userId);
  }

  /**
   * Garage #8 lapse: a VIP-only Name Frame / Title equipped while VIP is not
   * active reverts to the item it replaced (else the starter item); the VIP
   * item stays owned (greyed out). True when something was written.
   */
  async revertVipLapse(
    userId: string,
    doc: MongoEntity<PlayerInventory>,
  ): Promise<boolean> {
    const set: Record<string, unknown> = {};
    for (const slot of ['nameFrame', 'title'] as const) {
      const def = IDENTITY[slot];
      const current = doc[def.eqp] as number | null | undefined;
      if (current == null || !isVipOnlyItem(def.type, current)) continue;
      const prev = doc.vipRevert?.[slot] ?? null;
      const back =
        prev != null && this.owns(doc, this.ownOf(def.type), prev)
          ? prev
          : (STARTER_IDENTITY[slot] ?? null);
      set[def.eqp] = back;
      set[`vipRevert.${slot}`] = null;
    }
    if (!Object.keys(set).length) return false;
    await this.inventory.saveIdentity(userId, set);
    this.logger.log(`VIP lapse revert user=${userId}`);
    return true;
  }

  private ownOf(type: AssetType): keyof PlayerInventory {
    return type === AssetType.NAME_FRAME ? 'ownNameFrames' : 'ownTitles';
  }

  private owns(
    doc: MongoEntity<PlayerInventory>,
    own: keyof PlayerInventory,
    assetId: number,
  ): boolean {
    const list = (doc[own] ?? []) as { assetId: number }[];
    return list.some((a) => a.assetId === assetId);
  }

  private notOwned(type: AssetType, assetId: number) {
    return new BadRequestException({
      code: GARAGE_ERR.NOT_OWNED,
      message: `${type} ${assetId} is not owned. Get it in the Store.`,
    });
  }

  /** The car to change: the given owned car, else the selected one. */
  private carOf(
    doc: MongoEntity<PlayerInventory>,
    carSkinAssetId?: number,
  ): number {
    const skin = carSkinAssetId ?? doc.eqpGlobalSkin ?? null;
    if (skin === null || !this.owns(doc, 'ownCarSkins', skin)) {
      throw new BadRequestException({
        code: GARAGE_ERR.CAR_NOT_OWNED,
        message: `Car ${skin} is not owned.`,
      });
    }
    return skin;
  }

  private async carModelOf(skin: number): Promise<number> {
    const model = await this.assetData.getParentAssetId(
      AssetType.CAR_SKIN,
      skin,
    );
    if (model === undefined) {
      throw new NotFoundException({
        code: GARAGE_ERR.CAR_NOT_OWNED,
        message: `Car ${skin} has no model.`,
      });
    }
    return model;
  }

  private async configOf(userId: string, carAssetId: number, skin: number) {
    const all = (await this.carConfigs.findByUserId(userId)).data;
    return all.find(
      (c) => c.carAssetId === carAssetId && c.skinAssetId === skin,
    );
  }

  /** Legacy painter size for a zone: the car model's default × scale. */
  private async zoneRadius(
    carAssetId: number,
    location: DecalLocation,
    prev?: EquippedDecal,
  ): Promise<number> {
    try {
      const car = (await this.cars.findByAssetId(carAssetId)).data as {
        defaultDecalGeometry?: { location: DecalLocation; radius: number }[];
      };
      const hit = car?.defaultDecalGeometry?.find(
        (g) => g.location === location,
      );
      if (hit && hit.radius > 0) return hit.radius;
    } catch {
      // no car row: fall back to the stored placement
    }
    if (prev && Math.abs(prev.radius) > 0) {
      return Math.abs(prev.radius) / (prev.scale ?? 1);
    }
    return 0;
  }

  /** Slots as the client reads them: an asset id, or -1 when empty (BF9). */
  private toSlots(
    config?: Partial<CarConfig>,
    doc?: MongoEntity<PlayerInventory>,
    preBf9 = false,
  ): GarageSlotsRes {
    const decals: GarageDecalRes[] = (config?.eqpDecals ?? [])
      .filter((d) => LOCATION_ZONE.has(d.location))
      .map((d) => ({
        zone: LOCATION_ZONE.get(d.location)!,
        decalAssetId: d.decalAssetId,
        x: d.x ?? 0.5,
        y: d.y ?? 0.5,
        scale: d.scale ?? 1,
        radius: d.radius,
        angle: d.angle,
        flipped: d.flipped ?? d.radius < 0,
      }));
    return {
      rims: slotForClient(config, 'eqpRims', doc, preBf9),
      underglow: slotForClient(config, 'eqpUnderglow', doc, preBf9),
      exhaust: slotForClient(config, 'eqpExhaustFx', doc, preBf9),
      trail: slotForClient(config, 'eqpDriftTail', doc, preBf9),
      plateDeco: slotForClient(config, 'eqpPlateDecoration', doc, preBf9),
      engine: slotForClient(config, 'eqpEngineSound', doc, preBf9),
      horn: slotForClient(config, 'eqpHornSound', doc, preBf9),
      decals,
    };
  }

  /**
   * The plate on a Captain's selected car (Player Profile #7: another
   * Captain's CAR view shows their car as their Garage shows it), from the
   * inventory doc the caller already read; null with no car selected.
   */
  async selectedPlate(
    userId: string,
    doc: MongoEntity<PlayerInventory> | null,
  ): Promise<GarageCarLoadoutRes['plate'] | null> {
    const skin = doc?.eqpGlobalSkin ?? null;
    if (!doc || skin === null || skin < 0) return null;
    const carAssetId =
      doc.eqpCar ??
      (await this.assetData.getParentAssetId(AssetType.CAR_SKIN, skin)) ??
      null;
    const configs = (await this.carConfigs.findByUserId(userId)).data;
    const config = configs.find(
      (c) => c.carAssetId === carAssetId && c.skinAssetId === skin,
    );
    return (await this.plates(doc))(config);
  }

  /** The plate a car-config row shows: its owned plate, else the shared default 4235. */
  private async plates(
    doc: MongoEntity<PlayerInventory>,
  ): Promise<(config?: CarConfig) => GarageCarLoadoutRes['plate']> {
    const plates = new Map(
      (doc.ownPlateNumbers ?? []).map((p) => [p.assetId, p]),
    );
    const plateNames = await this.assetData.fetchFullDocs(
      [...plates.keys()].map((assetId) => ({
        assetType: AssetType.NUMBER_PLATE_NUMBER,
        assetId,
      })),
    );
    const defaultPlate = plates.get(DEFAULT_PLATE_ASSET_ID);
    const plateTiers = await this.inventory.plateTierConfig();
    return (config) => {
      const plateId = config?.eqpPlateNumber ?? null;
      const owned =
        plateId !== null && plateId >= 0 ? plates.get(plateId) : undefined;
      const plate = owned ?? defaultPlate;
      const plateDoc = owned
        ? plateNames.get(`${AssetType.NUMBER_PLATE_NUMBER}:${plateId}`)
        : undefined;
      const names = (plateDoc?.assetName ?? {}) as Record<string, string>;
      const display = owned
        ? owned.display || names.en || String(plateId)
        : CATALOG.defaultPlate.displayNumber;
      return {
        assetId: owned && plateId !== null ? plateId : DEFAULT_PLATE_ASSET_ID,
        isDefault: !owned,
        display,
        country: plate?.country ?? null,
        tier: plateTag(display, plateTiers, { isDefault: !owned }),
      };
    };
  }

  private async toLoadout(
    doc: MongoEntity<PlayerInventory>,
    configs: MongoEntity<CarConfig>[],
    vipActive: boolean,
  ): Promise<GarageLoadoutRes> {
    const skins = (doc.ownCarSkins ?? []).map((s) => s.assetId);
    const plateOf = await this.plates(doc);

    const cars: GarageCarLoadoutRes[] = [];
    for (const skin of skins) {
      const carAssetId =
        (await this.assetData.getParentAssetId(AssetType.CAR_SKIN, skin)) ??
        null;
      const config = configs.find(
        (c) => c.carAssetId === carAssetId && c.skinAssetId === skin,
      );
      cars.push({
        carSkinAssetId: skin,
        carModelAssetId: carAssetId,
        itemCode: catalogItemByRef(AssetType.CAR_SKIN, skin)?.code ?? null,
        ...this.toSlots(config, doc, isPreBf9Row(config)),
        plate: plateOf(config),
        kit: this.toSlots(config?.defaultConfig, doc, isPreBf9Row(config)),
      });
    }

    const [stickers, starter] = await Promise.all([
      this.inventory.findStickerLoadout(String(doc.userId)),
      this.starterConfig(),
    ]);

    return {
      selectedCar: {
        carSkinAssetId: doc.eqpGlobalSkin ?? null,
        carModelAssetId: doc.eqpCar ?? null,
      },
      identity: {
        character: doc.eqpCharacter ?? null,
        // BF35: never empty: an unset slot reads as PHO-S01 / PFR-S01
        photo: photoOrStarter(doc.eqpAvatar),
        photoFrame: frameOrStarter(doc.eqpAvatarFrame),
        nameFrame: doc.eqpNameFrame ?? null,
        title: doc.eqpTitle ?? null,
      },
      blankArt: garageBlankArtView(starter),
      cars,
      stickers: stickers.data,
      vipActive,
    };
  }
}
