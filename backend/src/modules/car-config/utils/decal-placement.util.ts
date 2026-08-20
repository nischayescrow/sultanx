import {
  DecalLocation,
  EquippedDecal,
} from '../schema/car-config.schema';

export const DECAL_LOCATION_ORDER: DecalLocation[] = [
  DecalLocation.FRONT,
  DecalLocation.REAR,
  DecalLocation.LEFT,
  DecalLocation.RIGHT,
  DecalLocation.TOP,
];

export type DecalGeometryLike = {
  location: DecalLocation;
  radius: number;
  angle: number;
};

/** Merge theme-pack decal ids with parent car default geometry by side order. */
export function buildEquippedDecalsFromTheme(
  decalAssetIds: readonly number[],
  carGeometry: readonly DecalGeometryLike[],
): EquippedDecal[] {
  const byLocation = new Map(carGeometry.map((geometry) => [geometry.location, geometry]));

  return decalAssetIds.map((decalAssetId, index) => {
    const location = DECAL_LOCATION_ORDER[index];
    const geometry = byLocation.get(location);

    return {
      decalAssetId,
      location,
      radius: geometry?.radius ?? 0,
      angle: geometry?.angle ?? 0,
    };
  });
}
