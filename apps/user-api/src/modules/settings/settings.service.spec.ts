import { NotFoundException } from '@nestjs/common';
import { model, Types } from 'mongoose';
import { SettingsService } from './settings.service';
import {
  DefaultGameSetting,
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
    setHudLayout: jest.fn(async () => true),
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

describe('SettingsService (SET-04, SET-05, SET-06, SET-12)', () => {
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
      sensitivity: 5,
    });
    expect(data.hudLayout).toBeNull();
    expect(data.privacy).toEqual({
      appear_in_viewer_lists: true,
      source: 'config_default',
    });
  });

  it('new accounts store the SET-05 defaults: sensitivity 5, no HUD layout (= Default), no drift button side', () => {
    const Model = model('GameSettingDefaultsSpec', GameSettingSchema);
    const doc = new Model({
      ...DefaultGameSetting,
      userId: new Types.ObjectId(),
    });
    expect(doc.controls.steeringSensitivity).toBe(5);
    expect(doc.hudLayout).toBeNull();
    expect(
      (doc.controls as unknown as Record<string, unknown>).driftButtonSide,
    ).toBeUndefined();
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
        sensitivity: 7,
      },
      privacy: { appear_in_viewer_lists: false },
    });
    expect(gameSettings.updateById).toHaveBeenCalledWith('gs1', 'u1', {
      sound: { voice: 40 },
      controls: {
        gameControlType: GameControlType.STEERING_WHEEL,
        steeringSensitivity: 7,
      },
      privacy: { appearInViewerLists: false },
    });
  });

  it('an empty PATCH writes nothing', async () => {
    const { service, gameSettings } = setup({ id: 'gs1' });
    await service.update('u1', {});
    expect(gameSettings.updateById).not.toHaveBeenCalled();
    expect(gameSettings.setHudLayout).not.toHaveBeenCalled();
  });

  it('BF54: PATCH hudLayout v2 stores every mode through the newest-wins write', async () => {
    const { service, gameSettings } = setup({ id: 'gs1' });
    const items = [
      {
        id: 'handbrake' as const,
        anchor: 'BL' as const,
        x: 540,
        y: 338,
        scale: 1.1,
        opacity: 0.8,
      },
      {
        id: 'exitCar' as const,
        anchor: 'BR' as const,
        x: 195,
        y: 520,
        scale: 0.85,
        opacity: 1,
      },
    ];
    await service.update('u1', {
      hudLayout: {
        version: 2,
        updatedAt: '2026-12-01T10:00:00.000Z',
        modes: { driftClub: { mirror: true, items } },
      },
    });
    expect(gameSettings.updateById).not.toHaveBeenCalled();
    expect(gameSettings.setHudLayout).toHaveBeenCalledWith('gs1', 'u1', {
      version: 2,
      updatedAt: new Date('2026-12-01T10:00:00.000Z'),
      modes: { driftClub: { mirror: true, items } },
    });
  });

  it('BF54: a version 1 PATCH (BF44 build) is copied to every mode with the steering choice', async () => {
    const { service, gameSettings } = setup({
      id: 'gs1',
      controls: { gameControlType: GameControlType.STEERING_WHEEL },
    });
    const v1 = [
      { id: 'steerLeft' as const, anchor: 'BL' as const, x: 181, y: 141, scale: 1, opacity: 1 },
      { id: 'steerWheel' as const, anchor: 'BL' as const, x: 260, y: 220, scale: 1.1, opacity: 1 },
      { id: 'minimap' as const, anchor: 'TL' as const, x: 300, y: 280, scale: 1, opacity: 0.6 },
    ];
    await service.update('u1', {
      hudLayout: { version: 1, updatedAt: '2026-12-01T10:00:00.000Z', items: v1 },
    });
    const stored = (
      gameSettings.setHudLayout.mock.calls[0] as unknown as [
        string,
        string,
        { version: number; modes: Record<string, { items: { id: string }[] }> },
      ]
    )[2];
    expect(stored.version).toBe(2);
    expect(Object.keys(stored.modes)).toEqual([
      'duel',
      'elimination',
      'driftClub',
      'training',
      'royalChase',
      'dhc',
    ]);
    expect(stored.modes.duel.items.map((i) => i.id)).toEqual([
      'steerWheel',
      'minimap',
    ]);
    expect(stored.modes.training.items.map((i) => i.id)).toEqual([
      'steerWheel',
    ]);
    // the same PATCH switching to tap buttons keeps the pair side instead
    const tap = setup({
      id: 'gs1',
      controls: { gameControlType: GameControlType.STEERING_WHEEL },
    });
    await tap.service.update('u1', {
      controls: { steering: 'tap_buttons' },
      hudLayout: { version: 1, updatedAt: '2026-12-01T10:00:00.000Z', items: v1 },
    });
    const tapStored = (
      tap.gameSettings.setHudLayout.mock.calls[0] as unknown as [
        string,
        string,
        { modes: Record<string, { items: { id: string }[] }> },
      ]
    )[2];
    // a lone steer arrow is dropped (it uses its default)
    expect(tapStored.modes.duel.items.map((i) => i.id)).toEqual(['minimap']);
  });

  it('BF44: a device clock ahead of the server is capped at the server time', () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    const stored = SettingsService.toHudLayout(
      { version: 2, updatedAt: '2030-01-01T00:00:00.000Z', modes: {} },
      now,
    );
    expect(stored.updatedAt).toEqual(now);
    const past = SettingsService.toHudLayout(
      { version: 2, updatedAt: '2026-12-08T10:00:00.000Z', modes: {} },
      now,
    );
    expect(past.updatedAt).toEqual(new Date('2026-12-08T10:00:00.000Z'));
    expect(past).toEqual({
      version: 2,
      updatedAt: new Date('2026-12-08T10:00:00.000Z'),
      modes: {},
    });
  });

  it('BF54: GET returns a stored version 2 layout with an ISO updatedAt', async () => {
    const elim = {
      mirror: false,
      items: [
        { id: 'gas', anchor: 'BR', x: 195, y: 201, scale: 1.3, opacity: 0.4 },
      ],
    };
    const { service } = setup({
      id: 'gs1',
      hudLayout: {
        version: 2,
        updatedAt: new Date('2026-12-09T10:00:00.000Z'),
        modes: { elimination: elim },
      },
    });
    const { data } = await service.get('u1');
    expect(data.hudLayout).toEqual({
      version: 2,
      updatedAt: '2026-12-09T10:00:00.000Z',
      modes: { elimination: elim },
    });
  });

  it('BF54: GET reads a stored version 1 layout as version 2 (copied to every mode)', async () => {
    const { service } = setup({
      id: 'gs1',
      hudLayout: {
        version: 1,
        updatedAt: new Date('2026-12-09T10:00:00.000Z'),
        items: [
          { id: 'gas', anchor: 'BR', x: 195, y: 201, scale: 1.3, opacity: 0.4 },
        ],
      },
    });
    const { data } = await service.get('u1');
    expect(data.hudLayout?.version).toBe(2);
    expect(data.hudLayout?.updatedAt).toBe('2026-12-09T10:00:00.000Z');
    for (const m of Object.values(data.hudLayout!.modes))
      expect(m).toEqual({
        mirror: false,
        items: [
          { id: 'gas', anchor: 'BR', x: 195, y: 201, scale: 1.3, opacity: 0.4 },
        ],
      });
    expect(Object.keys(data.hudLayout!.modes)).toHaveLength(6);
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
