/**
 * MF12 Â· Lobby selected mode (Lobby Config #25â€“28) against the development
 * Mongo + Redis (full app, guest accounts, real HTTP).
 * - A new Captain's selected mode is Drift Duel (login + profile load).
 * - PUT /user/selected-mode saves a live mode; it is kept across logins.
 * - Training, unknown codes (400) and locked / hidden modes (409
 *   MODE_UNAVAILABLE) are refused; nothing is stored.
 * - The admin locks / hides the saved mode â†’ login and profile answer Drift
 *   Duel; the stored choice comes back when the mode reopens.
 * Lobby Config is served from a test copy (the dev DB's active `lobby`
 * version is never written). Guests are removed by the harness cleanup.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=mf12-selected-mode --testPathIgnorePatterns=prod-live-api
 */
// The harness (AppModule) loads first so module files load in app order.
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import request from 'supertest';
import { Types } from 'mongoose';
import { ThrottlerBehindProxyGuard } from '../src/common/guards/throttler-behind-proxy.guard';
import { RemoteConfigService } from '../src/modules/config/config.service';
import {
  LOBBY_DEFAULTS,
  type LobbyConfig,
} from '../src/modules/config/keys/lobby.schema';

describe('MF12 Lobby selected mode (e2e)', () => {
  let h: E2eHarness;
  let lobby: LobbyConfig;

  beforeAll(async () => {
    jest
      .spyOn(ThrottlerBehindProxyGuard.prototype, 'canActivate')
      .mockResolvedValue(true);
    const realGet = RemoteConfigService.prototype.get;
    jest
      .spyOn(RemoteConfigService.prototype, 'get')
      .mockImplementation(function (this: RemoteConfigService, key: string) {
        if (key === 'lobby') return Promise.resolve(lobby);
        return (realGet as (k: string) => Promise<unknown>).call(this, key);
      } as never);
    h = await createE2eHarness();
  }, 120_000);

  beforeEach(() => {
    lobby = structuredClone(LOBBY_DEFAULTS);
  });

  afterAll(async () => {
    if (h) await closeHarness(h);
    jest.restoreAllMocks();
  }, 120_000);

  /** A new login ends the old session, so the session takes the new token. */
  const relogin = async (g: GuestSession) => {
    const res = await request(h.server)
      .post('/auth/login/guest')
      .send({ auth_id: g.authId, primaryPlatform: 0 });
    expect(res.status).toBe(200);
    g.accessToken = res.body.access_token as string;
    return res;
  };

  const profileMode = async (g: GuestSession) => {
    const res = await request(h.server)
      .get('/user/find')
      .query({ fields: 'selected_mode' })
      .set(h.authHeader(g.accessToken));
    expect(res.status).toBe(200);
    return res.body.data.selected_mode as string;
  };

  const select = (g: GuestSession, mode: unknown) =>
    request(h.server)
      .put('/user/selected-mode')
      .set(h.authHeader(g.accessToken))
      .send({ mode });

  const storedMode = async (g: GuestSession) => {
    const doc = await h.connection
      .collection('users')
      .findOne(
        { _id: new Types.ObjectId(g.mongoId) },
        { projection: { selectedMode: 1 } },
      );
    return (doc?.selectedMode ?? null) as string | null;
  };

  it('a new Captain gets Drift Duel at login and profile load (LC-R28)', async () => {
    const g = await h.auth('mf12-new');
    expect((g.raw.data as { selected_mode?: string }).selected_mode).toBe(
      'drift_duel',
    );
    await expect(profileMode(g)).resolves.toBe('drift_duel');

    const full = await request(h.server)
      .get('/user/find')
      .set(h.authHeader(g.accessToken));
    expect(full.body.data.selected_mode).toBe('drift_duel');
  });

  it('SELECT saves each live mode and the choice is kept across logins', async () => {
    const g = await h.auth('mf12-select');
    for (const mode of ['elimination', 'drift_club', 'drift_duel']) {
      const res = await select(g, mode);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ data: { selected_mode: mode } });
      await expect(profileMode(g)).resolves.toBe(mode);
    }

    await select(g, 'elimination');
    const again = await relogin(g);
    expect(again.status).toBe(200);
    expect(again.body.data.selected_mode).toBe('elimination');
  });

  it('refuses Training, unknown codes and modes that are off', async () => {
    const g = await h.auth('mf12-refuse');
    await select(g, 'drift_club');

    for (const bad of ['training', 'DriftDual', '', null]) {
      const res = await select(g, bad);
      expect(res.status).toBe(400);
    }

    // Post-launch modes ship off (shown locked).
    const off = await select(g, 'royal_chase');
    expect(off.status).toBe(409);
    expect(off.body.code).toBe('MODE_UNAVAILABLE');

    lobby.modes.elimination.auto_enabled = false;
    lobby.modes.elimination.custom_enabled = false;
    lobby.modes.elimination.message = { en: 'Back tonight' } as never;
    const locked = await select(g, 'elimination');
    expect(locked.status).toBe(409);
    expect(locked.body).toMatchObject({
      code: 'MODE_UNAVAILABLE',
      mode: 'elimination',
      message: 'Back tonight',
    });

    await expect(storedMode(g)).resolves.toBe('drift_club');
  });

  it('admin locks or hides the saved mode â†’ Drift Duel; it returns on reopen', async () => {
    const g = await h.auth('mf12-lock');
    expect((await select(g, 'elimination')).status).toBe(200);

    lobby.modes.elimination.auto_enabled = false;
    lobby.modes.elimination.custom_enabled = false;
    lobby.modes.elimination.when_off = 'locked';
    await expect(profileMode(g)).resolves.toBe('drift_duel');
    const locked = await relogin(g);
    expect(locked.body.data.selected_mode).toBe('drift_duel');

    lobby.modes.elimination.when_off = 'hidden';
    await expect(profileMode(g)).resolves.toBe('drift_duel');

    // A custom-only mode cannot be PLAYed from the Lobby either.
    lobby.modes.elimination.custom_enabled = true;
    await expect(profileMode(g)).resolves.toBe('drift_duel');

    // The stored choice is untouched; reopening the mode brings it back.
    await expect(storedMode(g)).resolves.toBe('elimination');
    lobby = structuredClone(LOBBY_DEFAULTS);
    await expect(profileMode(g)).resolves.toBe('elimination');
  });
});
