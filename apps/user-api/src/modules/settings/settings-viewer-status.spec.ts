import { NotFoundException } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { ACCOUNT_PRIVACY_DEFAULTS } from '../config/keys/account-privacy.schema';

/** BF34a NEW-9 · ADM-17b viewer opt-out, read only (never creates a doc). */
function setup(
  stored: boolean | null | 'no-doc',
  viewerDefault: boolean | null,
  byMarket?: Record<string, boolean>,
  country: string | null = null,
) {
  const gameSettings = {
    findByUserId: jest.fn(async () => {
      if (stored === 'no-doc') throw new NotFoundException();
      return { data: { privacy: { appearInViewerLists: stored } } };
    }),
    create: jest.fn(),
  };
  const config = {
    get: jest.fn(async () => ({
      ...ACCOUNT_PRIVACY_DEFAULTS,
      viewer_list_default: viewerDefault,
      viewer_list_default_by_market: byMarket,
    })),
  };
  const users = {
    findLeanById: jest.fn(async () => ({ storeCountry: country })),
  };
  const service = new SettingsService(
    gameSettings as never,
    config as never,
    {} as never,
    users as never,
  );
  return { service, gameSettings };
}

describe('SettingsService.viewerListStatus', () => {
  it("the Captain's own choice wins", async () => {
    const { service } = setup(false, true);
    await expect(service.viewerListStatus('u1')).resolves.toEqual({
      appear_in_viewer_lists: false,
      source: 'captain',
    });
  });

  it('no settings doc: the config default, and no doc is created', async () => {
    const { service, gameSettings } = setup('no-doc', false);
    await expect(service.viewerListStatus('u1')).resolves.toEqual({
      appear_in_viewer_lists: false,
      source: 'config_default',
    });
    expect(gameSettings.create).not.toHaveBeenCalled();
  });

  it('unset choice: the market default for the store country', async () => {
    const { service } = setup(null, true, { EG: false }, 'eg');
    await expect(service.viewerListStatus('u1')).resolves.toEqual({
      appear_in_viewer_lists: false,
      source: 'config_default',
    });
  });
});
