import { HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { GameApiService } from './game-api.service';

/**
 * BF69 (ADM-19b): Void, Suspend and Reclaim can answer 503 `REVERSAL_INCOMPLETE`
 * (the decision is saved, one part is missing). The page needs the game's own
 * status and body, so the proxy must not turn it into a 502 or a plain message.
 */
describe('GameApiService game answers', () => {
  const env = { get: () => 'http://game.test/' } as unknown as ConfigService;
  const service = new GameApiService(env);
  const realFetch = global.fetch;

  const answer = (status: number, body: unknown) =>
    jest.fn().mockResolvedValue(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );

  afterEach(() => {
    global.fetch = realFetch;
  });

  it('503 REVERSAL_INCOMPLETE keeps its status and its code', async () => {
    const body = {
      code: 'REVERSAL_INCOMPLETE',
      message: 'The decision is saved, but not everything was taken back yet.',
    };
    global.fetch = answer(503, body) as unknown as typeof fetch;
    const err: unknown = await service
      .post('/anti-cheat/admin/flags/f1/reclaim', 'Bearer t', { reason: 'r' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(503);
    expect((err as HttpException).getResponse()).toEqual(body);
  });

  it('a 200 answer with the BF69 reclaim fields is returned untouched', async () => {
    const body = {
      data: {
        flag: { flag_id: 'f1' },
        reclaim: {
          rc_owed: 30,
          rc_taken: 30,
          rc_short: 0,
          lxp_owed: 40,
          lxp_taken: 40,
          rxp_returned: 18,
          level_before: 8,
          level_after: 7,
          rank_after: { rank: 'salik', sub_tier: 3, rank_xp: 85 },
          pending: [],
        },
      },
    };
    global.fetch = answer(200, body) as unknown as typeof fetch;
    await expect(
      service.post('/anti-cheat/admin/flags/f1/void', 'Bearer t', {
        reason: 'r',
      }),
    ).resolves.toEqual(body);
  });
});
