import { NotFoundException } from '@nestjs/common';
import { model, Types } from 'mongoose';
import { SettingsService } from './settings.service';
import {
  DefaultGameSetting,
  DriftButtonSide,
  GameControlType,
  GameSettingSchema,
} from '../game-setting/schemas/game-setting.schema';
import {
  activeSignInMethods,
  effectiveViewerListFlag,
} from './types/settings.types';
import { ACCOUNT_PRIVACY_DEFAULTS } from '../config/keys/account-privacy.schema';

function setup(
  doc: Record<string, unknown> | null,
  viewerDefault: boolean | null = null,
  providers: { authType: number; status: number }[] = [
    { authType: 3, status: 0 },
  ],
  market: { country: string | null; byMarket?: Record<string, boolean> } = {
    country: null,
  },
) {
  let stored = doc;
  const gameSettings = {
    findByUserId: jest.fn(async () => {
      if (!stored) throw new NotFoundException();
      return { data: stored };
    }),
    create: jest.fn(async () => {
      stored = { id: 'gs1', ...DefaultGameSetting };
    }),
    updateById: jest.fn(async () => ({ status: true })),
  };
  const config = {
    get: jest.fn(async () => ({
      ...ACCOUNT_PRIVACY_DEFAULTS,
      viewer_list_default: viewerDefault,
      viewer_list_default_by_market: market.byMarket,
    })),
  };
  const authProviders = { findByUserId: jest.fn(async () => providers) };
  const users = {
    findLeanById: jest.fn(async () => ({ storeCountry: market.country })),
  };
  const service = new SettingsService(
    gameSettings as never,
    config as never,
    authProviders as never,
    users as never,
  );
  return { service, gameSettings };
}

describe('SettingsService (SET-04, SET-05, SET-12)', () => {
  it('a doc from before M12 reads with the Settings Defaults for missing fields', async () => {
    const { service } = setup({
      id: 'gs1',
      sound: { master: 50, music: 50, sfx: 50, engine: 50 },
      controls: { gameControlType: GameControlType.STEERING_WHEEL },
    });
    const { data } = await service.get('u1');
    expect(data.audio).toEqual({ master: 50, music: 50, sfx: 50, voice: 85 });
    expect(data.controls).toEqual({
      steering: 'steering_wheel',
      drift_button: 'right',
      sensitivity: 5,
    });
    expect(data.privacy).toEqual({
      appear_in_viewer_lists: true,
      source: 'config_default',
    });
  });

  it('new accounts store the SET-05 defaults: drift button right, sensitivity 5', () => {
    const Model = model('GameSettingDefaultsSpec', GameSettingSchema);
    const doc = new Model({
      ...DefaultGameSetting,
      userId: new Types.ObjectId(),
    });
    expect(doc.controls.driftButtonSide).toBe(DriftButtonSide.RIGHT);
    expect(doc.controls.steeringSensitivity).toBe(5);
  });

  it('no settings doc yet → creates the default doc first', async () => {
    const { service, gameSettings } = setup(null);
    const { data } = await service.get('u1');
    expect(gameSettings.create).toHaveBeenCalledWith('u1', DefaultGameSetting);
    expect(data.audio).toEqual({ master: 100, music: 75, sfx: 90, voice: 85 });
    expect(data.controls.steering).toBe('tap_buttons');
  });

  it('PATCH maps the GDD shape onto the game-setting doc', async () => {
    const { service, gameSettings } = setup({ id: 'gs1' });
    await service.update('u1', {
      audio: { voice: 40 },
      controls: {
        steering: 'steering_wheel',
        drift_button: 'left',
        sensitivity: 7,
      },
      privacy: { appear_in_viewer_lists: false },
    });
    expect(gameSettings.updateById).toHaveBeenCalledWith('gs1', 'u1', {
      sound: { voice: 40 },
      controls: {
        gameControlType: GameControlType.STEERING_WHEEL,
        driftButtonSide: DriftButtonSide.LEFT,
        steeringSensitivity: 7,
      },
      privacy: { appearInViewerLists: false },
    });
  });

  it('an empty PATCH writes nothing', async () => {
    const { service, gameSettings } = setup({ id: 'gs1' });
    await service.update('u1', {});
    expect(gameSettings.updateById).not.toHaveBeenCalled();
  });

  it('a market override applies until the Captain picks (OI-020)', async () => {
    const { service } = setup({ id: 'gs1' }, false);
    const { data } = await service.get('u1');
    expect(data.privacy).toEqual({
      appear_in_viewer_lists: false,
      source: 'config_default',
    });
  });

  it('no override: Captains appear by default (Legal Rule 7)', async () => {
    const { service } = setup({ id: 'gs1' }, null);
    const { data } = await service.get('u1');
    expect(data.privacy).toEqual({
      appear_in_viewer_lists: true,
      source: 'config_default',
    });
  });

  it('BF24: the store country market default wins over the global one (Profile #17)', async () => {
    const byMarket = { EG: false };
    const eg = setup({ id: 'gs1' }, true, undefined, {
      country: 'EG',
      byMarket,
    });
    expect((await eg.service.get('u1')).data.privacy).toEqual({
      appear_in_viewer_lists: false,
      source: 'config_default',
    });
    const ma = setup({ id: 'gs1' }, true, undefined, {
      country: 'MA',
      byMarket,
    });
    expect(
      (await ma.service.get('u1')).data.privacy.appear_in_viewer_lists,
    ).toBe(true);
    const unknown = setup({ id: 'gs1' }, null, undefined, {
      country: null,
      byMarket,
    });
    expect(
      (await unknown.service.get('u1')).data.privacy.appear_in_viewer_lists,
    ).toBe(true);
  });

  it('BF24: a Captain who picked keeps the pick in every market', async () => {
    const { service } = setup(
      { id: 'gs1', privacy: { appearInViewerLists: true } },
      null,
      undefined,
      { country: 'EG', byMarket: { EG: false } },
    );
    expect((await service.get('u1')).data.privacy.appear_in_viewer_lists).toBe(
      true,
    );
  });
});

describe('activeSignInMethods (SET-08)', () => {
  it('a guest has only guest', () => {
    expect(activeSignInMethods([{ authType: 3, status: 0 }])).toEqual([
      'guest',
    ]);
  });

  it('linking disables guest; unlinked rows and Facebook are left out', () => {
    expect(
      activeSignInMethods([
        { authType: 3, status: 1 },
        { authType: 2, status: 0 },
        { authType: 0, status: 0 },
        { authType: 1, status: 0 },
        { authType: 0, status: 2 },
      ]),
    ).toEqual(['google', 'apple']);
  });

  it('GET /settings carries the methods', async () => {
    const { service } = setup({ id: 'gs1' }, null, [
      { authType: 0, status: 0 },
      { authType: 3, status: 1 },
    ]);
    const { data } = await service.get('u1');
    expect(data.account).toEqual({ sign_in_methods: ['google'] });
  });
});

describe('effectiveViewerListFlag (Profile Rule 17)', () => {
  it.each([
    [false, true, { value: false, source: 'captain' }],
    [true, false, { value: true, source: 'captain' }],
    [null, false, { value: false, source: 'config_default' }],
    [undefined, true, { value: true, source: 'config_default' }],
  ])('stored %p, default %p', (stored, def, expected) => {
    expect(effectiveViewerListFlag(stored, def)).toEqual(expected);
  });
});
