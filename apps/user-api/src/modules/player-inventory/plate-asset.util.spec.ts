import { isOwnedPlateValid, isPlayerAssetActive } from './plate-asset.util';

describe('player-inventory plate-asset.util', () => {
  it('treats missing expiresAt as permanent', () => {
    expect(isPlayerAssetActive({ expiresAt: null })).toBe(true);
    expect(isPlayerAssetActive({})).toBe(true);
  });

  it('rejects expired lease plates', () => {
    expect(
      isPlayerAssetActive({
        expiresAt: new Date('2020-01-01'),
      }),
    ).toBe(false);
  });

  it('validates owned non-expired plates', () => {
    const plates = [
      { assetId: 9001, isNew: false, expiresAt: new Date('2099-01-01') },
    ];
    expect(isOwnedPlateValid(plates, 9001)).toBe(true);
    expect(isOwnedPlateValid(plates, 9999)).toBe(false);
  });
});
