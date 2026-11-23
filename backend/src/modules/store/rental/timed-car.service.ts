import { ConflictException, Injectable, Logger } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { AssetType } from '../../assetData/schemas/assetData.schema';
import {
  CATALOG_BY_CODE,
  catalogItemByRef,
  type CatalogItem,
} from '../../catalog/catalog.data';
import { CarConfigService } from '../../car-config/car-config.service';
import {
  FIELD_BY_TYPE,
  INVENTORY_FIELDS,
} from '../../player-inventory/inventory.fields';
import { PlayerInventoryService } from '../../player-inventory/player-inventory.service';
import {
  StoreGrantService,
  type DecalGeometry,
} from '../purchase/store-grant.service';
import { TIMED_SOURCES } from '../front/store-views';

export {
  RENTAL_SOURCE,
  TEST_DRIVE_SOURCE,
  TIMED_SOURCES,
} from '../front/store-views';

export interface TimedRowRef {
  field: string;
  assetId: number;
}

export interface TimedInstance {
  rows: TimedRowRef[];
  madeConfig: boolean;
}

const CAR_FIELDS = new Set(['ownCarSkins', 'ownCars']);
const SLOT_OF_OWN = new Map(
  INVENTORY_FIELDS.filter((f) => f.car).map((f) => [f.own, f.car!]),
);

/**
 * G07 timed car instances (Car Trial & Rental open item 1, "timed
 * instances"). A rented or test-driven car goes into the owned lists with its
 * model and kit (source `rental` / `test_drive`) and a car config with the
 * kit pre-installed, so the race, the Garage and every mode drive it as they
 * drive an owned car (Car Trial #7: full kit, full customization with owned
 * accessories, every mode incl. ranked). The legacy client only drives cars
 * in `owned_cars` / `owned_carSkins` and only applies kit items the account
 * owns, so the instance has to live there.
 *
 * At the end (Car Trial #8) the rows it added leave, its config and
 * placements go, its kit items leave any other car, and the driven car falls
 * back to an owned one. Owned accessories and the plate stay owned.
 */
@Injectable()
export class TimedCarService {
  private readonly logger = new Logger(TimedCarService.name);

  constructor(
    private readonly inventory: PlayerInventoryService,
    private readonly carConfigs: CarConfigService,
    private readonly grants: StoreGrantService,
  ) {}

  /** The model of a themed car (CAR-### → its car_model row). */
  static modelOf(car: CatalogItem): CatalogItem {
    const model = car.modelCode ? CATALOG_BY_CODE.get(car.modelCode) : null;
    if (!model || model.assetId === null || car.assetId === null) {
      throw new ConflictException({
        code: 'NOT_FOR_SALE',
        message: `${car.code} has no car model`,
      });
    }
    return model;
  }

  /** Decal geometry of the car's model, read before a transaction. */
  geometry(car: CatalogItem): Promise<DecalGeometry[]> {
    return this.grants.decalGeometry(TimedCarService.modelOf(car).assetId!);
  }

  /**
   * Puts the car in (idempotent): only the rows that were missing are
   * recorded, so the end removes exactly those. A row another timed
   * instance of the other kind holds (a Test Drive left open, then a rental)
   * passes to this one.
   */
  async add(
    userId: string,
    car: CatalogItem,
    source: string,
    at: Date,
    geometry: readonly DecalGeometry[],
    session: ClientSession | null,
  ): Promise<TimedInstance> {
    const model = TimedCarService.modelOf(car);
    const rows: TimedRowRef[] = [];
    const other = TIMED_SOURCES.filter((s) => s !== source);
    const put = async (field: string, assetId: number) => {
      const added = await this.inventory.pushOwnedIfAbsent(
        userId,
        field,
        { assetId, isNew: true, source, acquiredAt: at },
        session,
      );
      const moved =
        !added &&
        (await this.inventory.claimTimedRow(
          userId,
          field,
          assetId,
          other,
          { source, acquiredAt: at },
          session,
        ));
      if (added || moved) rows.push({ field, assetId });
    };
    await put('ownCarSkins', car.assetId!);
    await put('ownCars', model.assetId!);
    for (const code of car.kit ?? []) {
      const k = CATALOG_BY_CODE.get(code);
      if (!k?.type || k.assetId === null) continue;
      const kf = FIELD_BY_TYPE.get(k.type);
      if (kf) await put(kf.own, k.assetId);
    }
    const madeConfig = await this.carConfigs.createKitConfigInSession(
      userId,
      model.assetId!,
      car.assetId!,
      StoreGrantService.kitLoadout(car, geometry),
      session,
    );
    return { rows, madeConfig };
  }

  /** After the commit: the caches the race and the Garage read. */
  async afterAdd(userId: string): Promise<void> {
    await this.grants.afterCommit(userId, true);
  }

  /**
   * Takes the car out again. `prev` = the car driven before a Test Drive
   * (given back when still owned); otherwise the first owned car.
   */
  async remove(
    userId: string,
    car: CatalogItem,
    source: string,
    instance: TimedInstance,
    prev: { skin: number | null } = { skin: null },
  ): Promise<void> {
    const model = TimedCarService.modelOf(car);
    // only rows still held by this kind of instance: a row bought meanwhile
    // (Car Trial #9) or passed to the other kind stays, and so do its config
    // and the items on other cars
    // the stored document, not the cache: rows were written by raw updates
    const doc = ((await this.inventory.ownedSnapshot(userId, null)) ??
      {}) as Record<string, { assetId: number; source?: string }[]>;
    const live = instance.rows.filter((r) =>
      (doc[r.field] ?? []).some(
        (x) => x.assetId === r.assetId && x.source === source,
      ),
    );
    await this.inventory.pullTimedRows(userId, live, source);
    // the cache first: the driven-car fallback validates against it
    await this.inventory.refreshCaches(userId);
    const lent = live
      .filter(
        (r) => !CAR_FIELDS.has(r.field) && SLOT_OF_OWN.has(r.field as never),
      )
      .map((r) => ({
        slot: SLOT_OF_OWN.get(r.field as never) as string,
        assetId: r.assetId,
      }));
    const carGone = live.some(
      (r) => r.field === 'ownCarSkins' && r.assetId === car.assetId,
    );
    await this.carConfigs.removeTimedCar(
      userId,
      model.assetId!,
      car.assetId!,
      instance.madeConfig && carGone,
      lent,
    );
    await this.driveOwnedCar(userId, car.assetId!, prev.skin);
    await this.inventory.refreshCaches(userId);
  }

  /** The driven car is server state (Room R34): never a car that left. */
  private async driveOwnedCar(
    userId: string,
    goneSkin: number,
    prevSkin: number | null,
  ): Promise<void> {
    const doc = (await this.inventory.ownedSnapshot(userId, null)) ?? {};
    const skins = (doc.ownCarSkins ?? []) as {
      assetId: number;
      source?: string;
    }[];
    const has = (id: number | null) =>
      id !== null && skins.some((s) => s.assetId === id);
    const current = (doc.eqpGlobalSkin as number | null | undefined) ?? null;
    if (current !== goneSkin && has(current)) return;
    const pick = has(prevSkin)
      ? prevSkin
      : (skins.find(
          (s) =>
            !TIMED_SOURCES.includes(s.source ?? '') &&
            catalogItemByRef(AssetType.CAR_SKIN, s.assetId),
        )?.assetId ??
        skins[0]?.assetId ??
        null);
    if (pick === null || pick === current) return;
    try {
      await this.inventory.updateByUserId(userId, {
        equipped_globalSkin: pick,
      });
    } catch (e) {
      this.logger.warn(
        `driven car not moved off ${goneSkin} for ${userId}: ${String(e)}`,
      );
    }
  }

  /**
   * Selects the timed car as the driven car (Test Drive spawns it). Call
   * after `afterAdd`: the equip validates against the cached inventory.
   */
  async drive(userId: string, car: CatalogItem): Promise<void> {
    await this.inventory.updateByUserId(userId, {
      equipped_globalSkin: car.assetId!,
    });
  }
}
