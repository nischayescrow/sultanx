import { BadRequestException } from '@nestjs/common';
import { AssetDataService } from './asset-data.service';
import { AssetType } from './schemas/assetData.schema';

/** BF68 item 14: the item id is permanent; a combo part blocks a delete. */
describe('AssetDataService: permanent item id (BF68 item 14)', () => {
  const current = {
    _id: 'a1',
    assetType: AssetType.CHARACTER,
    assetId: 7,
    isActive: true,
    currencyType: undefined,
  };
  const build = (over: { linked?: boolean; inCombo?: boolean } = {}) => {
    const repo = {
      findById: jest.fn(async () => current),
      findByTypeAndId: jest.fn(async () => null),
      update: jest.fn(async () => undefined),
      deleteById: jest.fn(async () => current),
    };
    const gameData = {
      isLinkedByAssetRefId: jest.fn(async () => over.linked ?? false),
      isUsedInCombo: jest.fn(async () => over.inCombo ?? false),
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

  it('refuses to delete an asset that a combo lists; nothing is deleted', async () => {
    const { svc, repo } = build({ inCombo: true });
    await expect(svc.deleteById('a1')).rejects.toThrow(
      'A combo contains this asset',
    );
    expect(repo.deleteById).not.toHaveBeenCalled();
  });

  it('still refuses when game data links it, and deletes when nothing points at it', async () => {
    const linked = build({ linked: true });
    await expect(linked.svc.deleteById('a1')).rejects.toThrow(
      'Game data is linked',
    );
    const free = build();
    await expect(free.svc.deleteById('a1')).resolves.toMatchObject({
      message: 'Asset data deleted successfully',
    });
    expect(free.repo.deleteById).toHaveBeenCalledWith('a1');
  });
});
