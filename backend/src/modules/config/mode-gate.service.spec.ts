import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ClockService } from '@/modules/clock/clock.service';
import { GameModeCode } from '@/modules/gamemode/types/game-mode-code';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';
import { RemoteConfigService } from './config.service';
import { CAR_GRAB_DEFAULTS } from './keys/club.schema';
import { LOBBY_DEFAULTS, LobbyConfig, lobbySchema } from './keys/lobby.schema';
import {
  availabilityOf,
  MAINTENANCE,
  type MatchRoomKind,
  MODE_UNAVAILABLE,
  ModeGateService,
  pausesNewMatches,
} from './mode-gate.service';
import {
  fakeRedis,
  InMemoryConfigEntries,
  InMemoryConfigSnapshots,
} from './testing/in-memory-config.repos';

async function setup() {
  const redis = fakeRedis();
  const config = new RemoteConfigService(
    new InMemoryConfigEntries() as never,
    new InMemoryConfigSnapshots() as never,
    redis.service as never,
    redis.client as never,
    { record: async () => undefined } as never,
    new ClockService(),
  );
  await config.onModuleInit();
  const localization = {
    translateByI18: jest.fn((key: string, lang: Language) => `${key}:${lang}`),
  };
  const gate = new ModeGateService(config, localization as never);
  return { config, gate, localization };
}

function withDuel(
  patch: Partial<LobbyConfig['modes']['drift_duel']>,
): LobbyConfig {
  const lobby = structuredClone(LOBBY_DEFAULTS);
  lobby.modes.drift_duel = { ...lobby.modes.drift_duel, ...patch };
  return lobby;
}

async function activateLobby(
  config: RemoteConfigService,
  payload: LobbyConfig,
) {
  const draft = await config.createDraft('lobby', payload, { reason: 'test' });
  await config.activate('lobby', draft.version, { reason: 'test' });
}

describe('ModeGateService', () => {
  it('drains gracefully: a running match keeps its pinned config, the next ticket gets 409', async () => {
    const { config, gate } = await setup();
    await expect(
      gate.assertCanStart(GameModeCode.DRIFT_DUEL, 'auto'),
    ).resolves.toBeUndefined();
    // The running match pinned the config when its ticket was issued.
    const running = await config.snapshot();

    await activateLobby(config, withDuel({ auto_enabled: false }));

    const pinned = await config.resolve(running.snapshot_id, 'lobby');
    expect(availabilityOf(GameModeCode.DRIFT_DUEL, pinned).auto).toBe(true);

    const err = await gate
      .assertCanStart(GameModeCode.DRIFT_DUEL, 'auto', Language.ARABIC)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getStatus()).toBe(409);
    expect((err as ConflictException).getResponse()).toEqual({
      statusCode: 409,
      code: MODE_UNAVAILABLE,
      mode: GameModeCode.DRIFT_DUEL,
      message: 'common.ModeUnavailable:ar',
    });
    // Custom rooms for Duel are a separate switch (LC per-mode sheet).
    await expect(
      gate.canStart(GameModeCode.DRIFT_DUEL, 'custom'),
    ).resolves.toBe(true);
  });

  it('uses the admin message when one is set', async () => {
    const { config, gate } = await setup();
    await activateLobby(
      config,
      withDuel({
        auto_enabled: false,
        custom_enabled: false,
        message: { en: 'Back at 18:00', ar: 'نعود الساعة 18:00' },
      }),
    );
    await expect(
      gate.assertCanStart(GameModeCode.DRIFT_DUEL, 'auto', Language.ARABIC),
    ).rejects.toMatchObject({ response: { message: 'نعود الساعة 18:00' } });
    await expect(
      gate.availability(GameModeCode.DRIFT_DUEL),
    ).resolves.toMatchObject({
      state: 'locked',
    });
  });

  it('opens launch modes and locks post-launch modes by default', async () => {
    const { gate } = await setup();
    const modes = Object.fromEntries(
      (await gate.all()).map((m) => [m.code, m]),
    );

    expect(modes.drift_duel).toMatchObject({
      auto: true,
      custom: true,
      ranked: true,
      state: 'available',
    });
    expect(modes.elimination).toMatchObject({
      auto: true,
      custom: true,
      ranked: true,
    });
    expect(modes.training).toMatchObject({
      solo: true,
      auto: false,
      custom: false,
      ranked: false,
    });
    expect(modes.drift_club).toMatchObject({
      auto: true,
      custom: true,
      ranked: false,
    });
    for (const code of ['royal_chase', 'dhc_mini', 'dhc_long']) {
      expect(modes[code]).toMatchObject({
        auto: false,
        custom: false,
        state: 'locked',
      });
    }
    await expect(gate.canStart(GameModeCode.TRAINING, 'auto')).resolves.toBe(
      false,
    );
  });

  it('maintenance: new tickets get 503 MAINTENANCE from the 5-min warning; Training stays open (MV-R1)', async () => {
    const { config, gate } = await setup();
    const message = { en: 'Back at 02:00', ar: 'نعود 02:00' };
    const scheduleIn = async (ms: number) => {
      const draft = await config.createDraft('maintenance', {
        scheduled: {
          id: '01JAAAAAAAAAAAAAAAAAAAAAAA',
          start_at: new Date(Date.now() + ms).toISOString(),
          eta: null,
          message,
        },
        emergency: null,
      });
      await config.activate('maintenance', draft.version);
    };
    const blocked = async (code: GameModeCode, kind: MatchRoomKind) => {
      const err = await gate
        .assertCanStart(code, kind, Language.ARABIC)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      expect((err as ServiceUnavailableException).getResponse()).toMatchObject({
        statusCode: 503,
        code: MAINTENANCE,
        message: 'نعود 02:00',
      });
    };
    const matchStarts: [GameModeCode, MatchRoomKind][] = [
      [GameModeCode.DRIFT_DUEL, 'auto'],
      [GameModeCode.ELIMINATION, 'auto'],
      [GameModeCode.DRIFT_CLUB, 'auto'],
      [GameModeCode.DRIFT_DUEL, 'custom'],
      [GameModeCode.ELIMINATION, 'custom'],
      [GameModeCode.DRIFT_CLUB, 'custom'],
    ];

    // scheduled (1 h out): everything is open.
    await scheduleIn(3_600_000);
    for (const [code, kind] of matchStarts) {
      await expect(gate.assertCanStart(code, kind)).resolves.toBeUndefined();
    }
    await expect(
      gate.assertCanStart(GameModeCode.TRAINING, 'solo'),
    ).resolves.toBeUndefined();

    // warning (4 min out): Duel / Elimination / Club / Custom are paused.
    await scheduleIn(240_000);
    for (const [code, kind] of matchStarts) await blocked(code, kind);
    await expect(
      gate.assertCanStart(GameModeCode.TRAINING, 'solo'),
    ).resolves.toBeUndefined();

    // active (emergency): still no new matches; Training stays open.
    const draft = await config.createDraft('maintenance', {
      scheduled: null,
      emergency: {
        id: '01JAAAAAAAAAAAAAAAAAAAAAAA',
        started_at: new Date().toISOString(),
        eta: null,
        message,
      },
    });
    await config.activate('maintenance', draft.version);
    for (const [code, kind] of matchStarts) await blocked(code, kind);
    await expect(
      gate.assertCanStart(GameModeCode.TRAINING, 'solo'),
    ).resolves.toBeUndefined();
  });

  it('pausesNewMatches: warning and active only', () => {
    expect(pausesNewMatches('none')).toBe(false);
    expect(pausesNewMatches('scheduled')).toBe(false);
    expect(pausesNewMatches('warning')).toBe(true);
    expect(pausesNewMatches('active')).toBe(true);
  });

  it('hides a disabled mode when the admin chooses hidden', () => {
    const lobby = withDuel({
      auto_enabled: false,
      custom_enabled: false,
      when_off: 'hidden',
    });
    expect(availabilityOf(GameModeCode.DRIFT_DUEL, lobby).state).toBe('hidden');
  });

  it("carries the 'Will open by' timer on a locked tile only (LC-R3, G02)", () => {
    const at = '2026-11-02T08:00:00.000Z';
    const locked = withDuel({ auto_enabled: false, custom_enabled: false, opens_at: at });
    expect(availabilityOf(GameModeCode.DRIFT_DUEL, locked)).toMatchObject({ state: 'locked', opens_at: at });
    const hidden = withDuel({ auto_enabled: false, custom_enabled: false, when_off: 'hidden', opens_at: at });
    expect(availabilityOf(GameModeCode.DRIFT_DUEL, hidden).opens_at).toBeNull();
    const open = withDuel({ opens_at: at });
    expect(availabilityOf(GameModeCode.DRIFT_DUEL, open).opens_at).toBeNull();
    // versions stored before G02 have no opens_at: they read as null
    const old = structuredClone(LOBBY_DEFAULTS) as unknown as { modes: { drift_duel: Record<string, unknown> } };
    delete old.modes.drift_duel.opens_at;
    expect(lobbySchema.parse(old).modes.drift_duel.opens_at).toBeNull();
    expect(lobbySchema.safeParse({ ...LOBBY_DEFAULTS, modes: { ...LOBBY_DEFAULTS.modes,
      drift_duel: { ...LOBBY_DEFAULTS.modes.drift_duel, opens_at: 'soon' } } }).success).toBe(false);
  });
});

describe('Lobby Config payload rules', () => {
  it('rejects a scoring key in a lobby payload (LC-R2)', async () => {
    const { config } = await setup();
    await expect(
      config.createDraft('lobby', { ...LOBBY_DEFAULTS, scoring: { v: 2 } }),
    ).rejects.toBeInstanceOf(BadRequestException);

    const nested = structuredClone(LOBBY_DEFAULTS) as unknown as {
      modes: { drift_duel: Record<string, unknown> };
    };
    nested.modes.drift_duel.exp = 50;
    await expect(config.createDraft('lobby', nested)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('accepts the defaults (club room size 8, bot fill 30 s per mode)', () => {
    expect(LOBBY_DEFAULTS.club.room_size).toBe(8);
    expect(LOBBY_DEFAULTS.club.challenge_s).toBe(60);
    expect(LOBBY_DEFAULTS.club.roam_s).toBe(120);
    for (const mode of [
      'drift_duel',
      'elimination',
      'royal_chase',
      'dhc_mini',
      'dhc_long',
    ] as const) {
      expect(LOBBY_DEFAULTS.modes[mode].bot_fill_wait_s).toBe(30);
    }
    expect(LOBBY_DEFAULTS.modes.drift_duel.new_player_pool_matches).toBe(10);
  });

  it('rejects Car Grab frequency 2 and accepts 4 (H-#10 range 3–5)', async () => {
    const { config } = await setup();
    await expect(
      config.createDraft('club_car_grab', {
        ...CAR_GRAB_DEFAULTS,
        grab_slot_frequency: 2,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      config.createDraft('club_car_grab', {
        ...CAR_GRAB_DEFAULTS,
        grab_slot_frequency: 6,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      config.createDraft('club_car_grab', {
        ...CAR_GRAB_DEFAULTS,
        grab_slot_frequency: 4,
        car_stack: ['CAR-012', 'CAR-007'],
      }),
    ).resolves.toMatchObject({ version: 2 });
    expect(CAR_GRAB_DEFAULTS).toMatchObject({
      grab_slot_frequency: 4,
      announce_lead_s: 30,
      min_room_players: 4,
      winner_delay_enabled: false,
      consolation_reward_enabled: false,
    });
  });

  it('rejects a bad car id and an inverted active window', async () => {
    const { config } = await setup();
    await expect(
      config.createDraft('club_car_grab', {
        ...CAR_GRAB_DEFAULTS,
        car_stack: ['MDL-001'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      config.createDraft('club_car_grab', {
        ...CAR_GRAB_DEFAULTS,
        active_window: {
          from: '2026-11-02T00:00:00Z',
          to: '2026-11-01T00:00:00Z',
        },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
