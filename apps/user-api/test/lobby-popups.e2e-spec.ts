/**
 * Lobby surfacing popups (M05, LOB-01i / ADM-07) on the full app and the dev
 * Mongo:
 * - LIVE_OPS creates a popup through the T35 config admin API (DESIGN and
 *   MARKETING are refused) and `/config/client` serves it for its platform;
 * - `GET /lobby/popups` serves it to a Captain, `POST .../shown` counts one
 *   impression (a replay is not counted again), the 24 h cooldown hides it
 *   and refuses a second impression;
 * - one global 24 h cooldown holds every popup but Battle Pass ones (Lobby Config #21);
 * - an offer popup waits for Match 15 (Onboarding R4);
 * - a window across a season boundary is refused.
 *
 * The `popups` key goes live for a few seconds and is rolled back; the
 * `config_entries` and `lobby_popup_states` rows this spec adds are deleted.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=lobby-popups --testPathIgnorePatterns=prod-live-api
 */
import { randomUUID } from 'crypto';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RemoteConfigService } from '../src/modules/config/config.service';

const ROLE = { LIVE_OPS: 2, DESIGN: 3, MARKETING: 4 } as const;
type RoleName = keyof typeof ROLE;

describe('Lobby popups M05 (e2e)', () => {
  let h: E2eHarness;
  let config: RemoteConfigService;
  let player: GuestSession;
  const staff = {} as Record<RoleName, GuestSession>;
  const created: Array<{ key: string; version: number }> = [];
  let popupsBefore = 0;

  beforeAll(async () => {
    h = await createE2eHarness();
    config = h.app.get(RemoteConfigService);
    player = await h.auth('lobby-popup-player');
    for (const name of Object.keys(ROLE) as RoleName[]) {
      const s = await h.auth(`lobby-popup-${name.toLowerCase()}`);
      await h.connection
        .collection('users')
        .updateOne(
          { _id: new Types.ObjectId(s.mongoId) },
          { $set: { role: ROLE[name] } },
        );
      staff[name] = s;
    }
    popupsBefore = (await config.getActive('popups', { fresh: true })).version;
  }, 240000);

  afterAll(async () => {
    try {
      const popups = await config.getActive('popups', { fresh: true });
      if (popupsBefore > 0 && popups.version !== popupsBefore) {
        await config
          .activate('popups', popupsBefore, {
            reason: 'e2e lobby-popups: restore',
          })
          .catch((err: unknown) =>
            console.error(`popups NOT restored to v${popupsBefore}`, err),
          );
      }
      for (const row of created) {
        await h.connection
          .collection('config_entries')
          .deleteOne({ ...row, status: { $ne: 'active' } });
      }
      await h.connection.collection('lobby_popup_states').deleteMany({
        userId: { $in: [new Types.ObjectId(player.mongoId)] },
      });
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  const as = (name: RoleName | 'PLAYER') =>
    h.authHeader(
      name === 'PLAYER' ? player.accessToken : staff[name].accessToken,
    );

  /** A window around now that stays inside the current season. */
  const windowNow = () => {
    const now = Date.now();
    return {
      from: new Date(now - 60_000).toISOString(),
      to: new Date(now + 3_600_000).toISOString(),
    };
  };

  const popup = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    enabled: true,
    target: { kind: 'event', ref: 'EVT-E2E' },
    title: { en: `e2e ${id}`, ar: null },
    body: { en: 'e2e popup body', ar: null },
    cta: { en: 'Open event', ar: null },
    art: null,
    window: windowNow(),
    priority: 1,
    audience: 'all',
    platforms: ['android'],
    min_build: null,
    per_session: 1,
    cooldown_h: 24,
    per_day: null,
    per_window: null,
    ...over,
  });

  const draft = (name: RoleName, payload: unknown, reason: string) =>
    request(h.server)
      .post('/config/admin/popups/drafts')
      .set(as(name))
      .send({ payload, reason });

  it('only ADMIN / LIVE_OPS may draft popups', async () => {
    const payload = { max_per_session: 1, items: [] };
    for (const name of ['DESIGN', 'MARKETING'] as RoleName[]) {
      const res = await draft(name, payload, 'e2e lobby-popups refused');
      expect(res.status).toBe(403);
    }
  });

  it('refuses a window across a season boundary', async () => {
    const res = await draft(
      'LIVE_OPS',
      {
        max_per_session: 1,
        items: [
          popup('POP-901', {
            window: {
              from: '2026-12-20T00:00:00.000Z',
              to: '2027-01-05T00:00:00.000Z',
            },
          }),
        ],
      },
      'e2e lobby-popups season',
    );
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('POPUP_WINDOW_SEASON');
  });

  it('goes live, serves once per cooldown, keeps offers back before Match 15', async () => {
    const reason = `e2e lobby-popups ${randomUUID().slice(0, 8)}`;
    const res = await draft(
      'LIVE_OPS',
      {
        max_per_session: 1,
        items: [
          popup('POP-901'),
          popup('POP-902', {
            priority: 2,
            target: { kind: 'offer', ref: 'BND-001' },
          }),
          popup('POP-903', { platforms: ['ios'] }),
        ],
      },
      reason,
    );
    expect(res.status).toBe(201);
    const version = res.body.data.version as number;
    created.push({ key: 'popups', version });
    const live = await request(h.server)
      .post(`/config/admin/popups/versions/${version}/activate`)
      .set(as('LIVE_OPS'))
      .send({ reason });
    expect(live.status).toBe(200);

    // Public config: live popups for the platform, not filtered per Captain.
    const client = await request(h.server).get(
      '/config/client?platform=android&build=1',
    );
    expect(client.status).toBe(200);
    expect(
      client.body.data.popups.items.map((p: { id: string }) => p.id),
    ).toEqual(['POP-901', 'POP-902']);
    expect(client.body.data.versions.popups).toBe(version);

    // Per Captain: a new guest has 0 matches, so the offer waits.
    const mine = await request(h.server)
      .get('/lobby/popups?platform=android')
      .set(as('PLAYER'));
    expect(mine.status).toBe(200);
    expect(mine.body.data.max_per_session).toBe(1);
    expect(mine.body.data.items.map((p: { id: string }) => p.id)).toEqual([
      'POP-901',
    ]);
    expect(mine.body.data.items[0]).toMatchObject({
      title: 'e2e POP-901',
      cta: 'Open event',
      target: { kind: 'event', ref: 'EVT-E2E' },
      cooldown_h: 24,
    });

    const impression = randomUUID();
    const shown = await request(h.server)
      .post('/lobby/popups/POP-901/shown')
      .set(as('PLAYER'))
      .send({ impression_id: impression });
    expect(shown.status).toBe(200);
    expect(shown.body.data).toMatchObject({ id: 'POP-901', replay: false });
    const replay = await request(h.server)
      .post('/lobby/popups/POP-901/shown')
      .set(as('PLAYER'))
      .send({ impression_id: impression });
    expect(replay.status).toBe(200);
    expect(replay.body.data).toMatchObject({
      replay: true,
      shown_at: shown.body.data.shown_at,
    });
    const row = await h.connection
      .collection('lobby_popup_states')
      .findOne({ userId: new Types.ObjectId(player.mongoId) });
    expect(row).toMatchObject({ popupId: 'POP-901', dayCount: 1 });

    const again = await request(h.server)
      .post('/lobby/popups/POP-901/shown')
      .set(as('PLAYER'))
      .send({ impression_id: randomUUID() });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('POPUP_NOT_ELIGIBLE');

    const ids = async () =>
      (
        await request(h.server)
          .get('/lobby/popups?platform=android')
          .set(as('PLAYER'))
      ).body.data.items.map((p: { id: string }) => p.id);
    const userId = new Types.ObjectId(player.mongoId);
    /** The Captain's last shown popup was `hours` ago (the global cooldown is 24 h, Lobby Config #21). */
    const shownAgo = (hours: number) =>
      h.connection
        .collection('lobby_popup_states')
        .updateMany(
          { userId },
          { $set: { lastShownAt: new Date(Date.now() - hours * 3_600_000) } },
        );
    const setMatches = async (n: number) => {
      await h.connection
        .collection('users')
        .updateOne({ _id: userId }, { $set: { completedMatches: n } });
      await h.redis.del(`userData:${player.mongoId}:canonical`);
    };

    // One global 24 h cooldown holds every popup except Battle Pass ones.
    expect(await ids()).toEqual([]);

    // Cooldown passed, still fewer than 15 matches: the event is back, the offer waits (Onboarding R4).
    await shownAgo(25);
    expect(await ids()).toEqual(['POP-901']);

    // Show it again: the cooldown starts over.
    const second = await request(h.server)
      .post('/lobby/popups/POP-901/shown')
      .set(as('PLAYER'))
      .send({ impression_id: randomUUID() });
    expect(second.status).toBe(200);

    // Matches 15+: the offer is no longer held back by the match rule, but the cooldown still holds it.
    await setMatches(15);
    expect(await ids()).toEqual([]);

    // Cooldown passed and 15 matches: the offer is served (after the event, by priority).
    await shownAgo(25);
    expect(await ids()).toEqual(['POP-901', 'POP-902']);

    const back = await request(h.server)
      .post('/config/admin/popups/rollback')
      .set(as('LIVE_OPS'))
      .send({ version: popupsBefore, reason: `${reason} rollback` });
    expect(back.status).toBe(200);
  });

  it('validates the impression body and the popup id', async () => {
    const bad = await request(h.server)
      .post('/lobby/popups/POP-901/shown')
      .set(as('PLAYER'))
      .send({ impression_id: 'not-a-uuid' });
    expect(bad.status).toBe(400);
    const badId = await request(h.server)
      .post('/lobby/popups/x/shown')
      .set(as('PLAYER'))
      .send({ impression_id: randomUUID() });
    expect(badId.status).toBe(400);
    const anon = await request(h.server).get('/lobby/popups');
    expect(anon.status).toBe(401);
  });
});
