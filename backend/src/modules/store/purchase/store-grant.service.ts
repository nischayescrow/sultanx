import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { AssetType } from '../../assetData/schemas/assetData.schema';
import {
  CATALOG_BY_CODE,
  type CatalogItem,
  type KitSlot,
} from '../../catalog/catalog.data';
import { CarService } from '../../car/car.service';
import { CarConfigService } from '../../car-config/car-config.service';
import type { CarThemeLoadoutDto } from '../../car-config/dto/create-car-config.dto';
import { buildEquippedDecalsFromTheme } from '../../car-config/utils/decal-placement.util';
import { FIELD_BY_TYPE } from '../../player-inventory/inventory.fields';
import { PlayerInventoryService } from '../../player-inventory/player-inventory.service';
import type { StoreOrderGrantItem } from '../schemas/store-front.schema';
import { TIMED_SOURCES, ownedCodes } from '../front/store-views';

/** Ownership record source of store purchases (Garage #5; M15). */
export const STORE_SOURCE = 'store';
/** Kit items: 'kit — theme name' (Car Instance & Kit #7). */
export const KIT_SOURCE = 'kit';

const KIT_FIELD: Readonly<Record<KitSlot, keyof CarThemeLoadoutDto | null>> = {
  rims: 'eqpRims',
  underglow: 'eqpUnderglow',
  exhaust: 'eqpExhaustFx',
  engine: 'eqpEngineSound',
  horn: 'eqpHornSound',
  trail: 'eqpDriftTail',
  decal: null,
};

export type DecalGeometry = { location: number; radius: number; angle: number };

/**
 * M17 purchase grant, on the purchase transaction's session:
 * - an item goes into its owned list (stickers by STK code), source `store`;
 * - a themed car brings its model, its kit items (account-wide, source
 *   `kit`) and a car config with the kit pre-installed as both the loadout
 *   and the factory reset (Car Instance & Kit #1, #5, #7, #8). The plate is
 *   never in a kit (#9).
 * An already owned item aborts with 409 ALREADY_OWNED (Store Catalog #2).
 * G07: a car held for a rental / Test Drive is converted (its rows become
 * `store` / `kit`, its config and customization stay; Car Trial #9).
 */
@Injectable()
export class StoreGrantService {
  constructor(
    private readonly inventory: PlayerInventoryService,
    private readonly carConfigs: CarConfigService,
    private readonly cars: CarService,
  ) {}

  /** Decal geometry of a model (read before the transaction). */
  async decalGeometry(modelAssetId: number): Promise<DecalGeometry[]> {
    try {
      const { data } = await this.cars.findAll();
      const car = (
        data as { assetId: number; defaultDecalGeometry?: DecalGeometry[] }[]
      ).find((c) => c.assetId === modelAssetId);
      return car?.defaultDecalGeometry ?? [];
    } catch {
      return [];
    }
  }

  /** Kit loadout of a themed car (slot → kit item asset id). */
  static kitLoadout(
    car: CatalogItem,
    geometry: readonly DecalGeometry[],
  ): CarThemeLoadoutDto {
    const loadout: Record<string, unknown> = { eqpDecals: [] };
    const decals: number[] = [];
    for (const code of car.kit ?? []) {
      const k = CATALOG_BY_CODE.get(code);
      if (!k?.kitSlot || k.assetId === null) continue;
      const field = KIT_FIELD[k.kitSlot];
      if (field) loadout[field] = k.assetId;
      else decals.push(k.assetId);
    }
    if (decals.length) {
      loadout.eqpDecals = buildEquippedDecalsFromTheme(decals, geometry);
    }
    return loadout;
  }

  async grant(
    userId: string,
    item: CatalogItem,
    at: Date,
    session: ClientSession | null,
    geometry: readonly DecalGeometry[] = [],
  ): Promise<StoreOrderGrantItem[]> {
    if (!item.type || item.assetId === null) {
      throw new ConflictException({
        code: 'NOT_FOR_SALE',
        message: `${item.code} is not an inventory item`,
      });
    }
    const snapshot = await this.inventory.ownedSnapshot(userId, session);
    if (!snapshot) throw new NotFoundException('Player inventory not found!');
    const owned = (msg: string) =>
      new ConflictException({ code: 'ALREADY_OWNED', message: msg });

    if (item.type === AssetType.STICKER) {
      const added = await this.inventory.pushStickerIfAbsent(
        userId,
        item.code,
        STORE_SOURCE,
        at,
        session,
      );
      if (!added) throw owned(`${item.code} is already owned`);
      return [
        {
          itemCode: item.code,
          assetType: item.type,
          assetId: item.assetId,
          kit: false,
        },
      ];
    }

    const field = FIELD_BY_TYPE.get(item.type);
    if (!field) {
      throw new ConflictException({
        code: 'NOT_FOR_SALE',
        message: `${item.code} has no inventory list`,
      });
    }
    const row = (assetId: number, source: string) => ({
      assetId,
      isNew: true,
      source,
      acquiredAt: at,
    });
    // G07: a rented / test-driven row becomes the bought one (Car Trial #9:
    // buying mid-term converts; the car config, i.e. the customization, stays).
    const claim = (own: string, assetId: number, source: string) =>
      this.inventory.claimTimedRow(
        userId,
        own,
        assetId,
        TIMED_SOURCES,
        { source, acquiredAt: at },
        session,
      );
    const added =
      (await this.inventory.pushOwnedIfAbsent(
        userId,
        field.own,
        row(item.assetId, STORE_SOURCE),
        session,
      )) || (await claim(field.own, item.assetId, STORE_SOURCE));
    if (!added) throw owned(`${item.code} is already owned`);
    const granted: StoreOrderGrantItem[] = [
      {
        itemCode: item.code,
        assetType: item.type,
        assetId: item.assetId,
        kit: false,
      },
    ];
    if (item.type !== AssetType.CAR_SKIN) return granted;

    // Themed car: model + kit + its own config (kit pre-installed).
    const model = item.modelCode
      ? CATALOG_BY_CODE.get(item.modelCode)
      : undefined;
    if (!model || model.assetId === null) {
      throw new ConflictException({
        code: 'NOT_FOR_SALE',
        message: `${item.code} has no car model`,
      });
    }
    if (
      !(await this.inventory.pushOwnedIfAbsent(
        userId,
        'ownCars',
        row(model.assetId, STORE_SOURCE),
        session,
      ))
    ) {
      await claim('ownCars', model.assetId, STORE_SOURCE);
    }
    for (const code of item.kit ?? []) {
      const k = CATALOG_BY_CODE.get(code);
      if (!k?.type || k.assetId === null) continue;
      const kf = FIELD_BY_TYPE.get(k.type);
      if (!kf) continue;
      const kitAdded =
        (await this.inventory.pushOwnedIfAbsent(
          userId,
          kf.own,
          row(k.assetId, KIT_SOURCE),
          session,
        )) || (await claim(kf.own, k.assetId, KIT_SOURCE));
      if (kitAdded)
        granted.push({
          itemCode: k.code,
          assetType: k.type,
          assetId: k.assetId,
          kit: true,
        });
    }
    await this.carConfigs.createKitConfigInSession(
      userId,
      model.assetId,
      item.assetId,
      StoreGrantService.kitLoadout(item, geometry),
      session,
    );
    return granted;
  }

  /** Fast pre-check before pricing / balance (the in-transaction guard stays authoritative). */
  async owns(userId: string, itemCode: string): Promise<boolean> {
    const doc = await this.inventory.ownedSnapshot(userId, null);
    return ownedCodes(doc).has(itemCode);
  }

  /** After the commit: the inventory and car-config caches. */
  async afterCommit(userId: string, car: boolean): Promise<void> {
    await this.inventory.refreshCaches(userId);
    if (car) await this.carConfigs.refreshUserCache(userId);
  }
}
