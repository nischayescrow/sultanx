import { DecalLocation } from '../schema/car-config.schema';
import { buildEquippedDecalsFromTheme } from './decal-placement.util';

describe('buildEquippedDecalsFromTheme', () => {
  const carGeometry = [
    { location: DecalLocation.FRONT, radius: 0.5, angle: 15 },
    { location: DecalLocation.REAR, radius: 0.4, angle: -5 },
    { location: DecalLocation.LEFT, radius: 0.3, angle: 10 },
  ];

  it('maps decal ids to geometry in front -> rear -> left order', () => {
    expect(buildEquippedDecalsFromTheme([101, 102, 103], carGeometry)).toEqual([
      { decalAssetId: 101, location: DecalLocation.FRONT, radius: 0.5, angle: 15 },
      { decalAssetId: 102, location: DecalLocation.REAR, radius: 0.4, angle: -5 },
      { decalAssetId: 103, location: DecalLocation.LEFT, radius: 0.3, angle: 10 },
    ]);
  });

  it('uses zero geometry when car has no entry for a slot', () => {
    expect(buildEquippedDecalsFromTheme([201], [])).toEqual([
      { decalAssetId: 201, location: DecalLocation.FRONT, radius: 0, angle: 0 },
    ]);
  });
});
