import { BadRequestException } from '@nestjs/common';
import { AssetDataService } from './asset-data.service';
import { AssetType } from './schemas/assetData.schema';

/** BF68 item 14: the item id is permanent and an item is never deleted. */
describe('AssetDataService: permanent item id, no delete (BF68 item 14)', () => {
  const current = {
    _id: 'a1',
    assetType: AssetType.CHARACTER,
    assetId: 7,
    isActive: true,
    currencyType: undefined,
  };
  const build = () => {
    const repo = {
      findById: jest.fn(async () => current),
      findByTypeAndId: jest.fn(async () => null),
      update: jest.fn(async () => undefined),
      deleteById: jest.fn(async () => current),
    };
    const gameData = {
      hasActiveLinkedByAssetRefId: jest.fn(async () => false),
    };
    const redis = { del: jest.fn(async () => undefined), get: jest.fn() };
    const svc = new AssetDataService(
      repo as never,
      {} as never,
      redis as never,
      gameData as never,
      {} as never,
    );
    // cache clean-up is not under test
    (
      svc as unknown as { invalidateCaches: () => Promise<void> }
    ).invalidateCaches = async () => undefined;
    return { svc, repo, gameData };
  };

  it('refuses a changed assetId or assetType; nothing is written', async () => {
    const { svc, repo } = build();
    await expect(svc.updateById('a1', { assetId: 8 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      svc.updateById('a1', { assetType: AssetType.EMOTE }),
    ).rejects.toThrow('cannot be changed after the item is created');
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('the same assetId / assetType passes (the form sends them back unchanged)', async () => {
    const { svc, repo } = build();
    await expect(
      svc.updateById('a1', {
        assetId: 7,
        assetType: AssetType.CHARACTER,
        rarity: undefined,
      }),
    ).resolves.toMatchObject({ message: 'Asset data updated successfully' });
    expect(repo.update).toHaveBeenCalledTimes(1);
  });

  it('never deletes: every delete call is refused with a clear message; nothing is removed', () => {
    const { svc, repo } = build();
    expect(() => svc.deleteById('a1')).toThrow(BadRequestException);
    expect(() => svc.deleteById('a1')).toThrow('Asset data cannot be deleted');
    expect(() => svc.deleteById('a1')).toThrow('switch the item off');
    expect(repo.deleteById).not.toHaveBeenCalled();
  });
});
