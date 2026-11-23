import {
  CATALOG_BY_CODE,
  type CatalogItem,
  type KitSlot,
} from '../../catalog/catalog.data';
import type { CarThemeLoadoutDto } from '../dto/create-car-config.dto';
import { buildEquippedDecalsFromTheme } from './decal-placement.util';

export type KitDecalGeometry = {
  location: number;
  radius: number;
  angle: number;
};

/** Kit slot → per-car config field (decals are placed, not a single slot). */
export const KIT_FIELD: Readonly<
  Record<KitSlot, keyof CarThemeLoadoutDto | null>
> = {
  rims: 'eqpRims',
  underglow: 'eqpUnderglow',
  exhaust: 'eqpExhaustFx',
  engine: 'eqpEngineSound',
  horn: 'eqpHornSound',
  trail: 'eqpDriftTail',
  decal: null,
};

/** The kit items of a themed car (catalog rows with a slot and an asset id). */
export function kitItemsOf(car: CatalogItem): CatalogItem[] {
  return (car.kit ?? [])
    .map((code) => CATALOG_BY_CODE.get(code))
    .filter(
      (k): k is CatalogItem =>
        Boolean(k?.kitSlot && k.type) && k!.assetId !== null,
    );
}

/**
 * Kit loadout of a themed car: slot → kit item asset id, theme decals placed
 * on the model (Car Instance & Kit #5, Kit Ladder). Used as both the car's
 * loadout and its factory kit (Restore factory kit, #8): by the M17 purchase
 * grant and by the starter car (CAR-001 + Common kit, Garage › Starter
 * Loadout; BF9 §39).
 */
export function kitLoadoutOf(
  car: CatalogItem,
  geometry: readonly KitDecalGeometry[],
): CarThemeLoadoutDto {
  const loadout: Record<string, unknown> = { eqpDecals: [] };
  const decals: number[] = [];
  for (const k of kitItemsOf(car)) {
    const field = KIT_FIELD[k.kitSlot!];
    if (field) loadout[field] = k.assetId;
    else decals.push(k.assetId!);
  }
  if (decals.length) {
    loadout.eqpDecals = buildEquippedDecalsFromTheme(decals, geometry);
  }
  return loadout;
}
