import { HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ACCESS_KEY, type AccessRule } from '@/common/access/access.decorators';
import type { GameApiService } from '@/modules/game-api/game-api.service';
import { AntiCheatController } from './anti-cheat.controller';

/** BF34a #12: ADM-19a / 19b through the game's `anti-cheat/admin` routes. */
describe('anti-cheat review proxy', () => {
  const req = { headers: { authorization: 'Bearer t' } } as unknown as Request;
  const game = { get: jest.fn(), post: jest.fn() };
  const ctrl = new AntiCheatController(game as unknown as GameApiService);

  beforeEach(() => {
    jest.clearAllMocks();
    game.get.mockResolvedValue({ data: [] });
    game.post.mockResolvedValue({ data: {} });
  });

  it('reads forward the filters they know, with the staff token', async () => {
    await ctrl.flags(req, {
      status: 'open',
      level: '',
      player_id: '1234567890',
      page: 2,
      evil: 'x',
    });
    expect(game.get).toHaveBeenCalledWith(
      '/anti-cheat/admin/flags?status=open&player_id=1234567890&page=2',
      'Bearer t',
    );
    await ctrl.counts(req, { days: '30' });
    expect(game.get).toHaveBeenLastCalledWith(
      '/anti-cheat/admin/counts?days=30',
      'Bearer t',
    );
    await ctrl.layers(req);
    expect(game.get).toHaveBeenLastCalledWith(
      '/anti-cheat/admin/layers',
      'Bearer t',
    );
    await ctrl.flag(req, 'a/b');
    expect(game.get).toHaveBeenLastCalledWith(
      '/anti-cheat/admin/flags/a%2Fb',
      'Bearer t',
    );
  });

  it('decisions send the reason only; Suspend adds its length and note', async () => {
    await ctrl.release(req, 'f1', { reason: 'ok', confidence: 'high' });
    expect(game.post).toHaveBeenLastCalledWith(
      '/anti-cheat/admin/flags/f1/release',
      'Bearer t',
      { reason: 'ok' },
    );
    await ctrl.void(req, 'f1', { reason: 'r' });
    await ctrl.reclaim(req, 'f1', { reason: 'r' });
    expect(game.post.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      '/anti-cheat/admin/flags/f1/release',
      '/anti-cheat/admin/flags/f1/void',
      '/anti-cheat/admin/flags/f1/reclaim',
    ]);
    await ctrl.suspend(req, 'f1', {
      reason: 'r',
      permanent: false,
      duration_days: 7,
      note: 'n',
      confidence: 'low',
    });
    expect(game.post).toHaveBeenLastCalledWith(
      '/anti-cheat/admin/flags/f1/suspend',
      'Bearer t',
      { reason: 'r', permanent: false, duration_days: 7, note: 'n' },
    );
  });

  it('a game refusal (held result) comes back as it is', async () => {
    game.post.mockRejectedValueOnce(
      new HttpException({ code: 'HELD_RELEASE_NEEDS_SETTLE' }, 409),
    );
    await expect(ctrl.release(req, 'f1', { reason: 'r' })).rejects.toThrow(
      HttpException,
    );
  });

  const BF69_RECLAIM = {
    rc_owed: 30,
    rc_taken: 30,
    rc_short: 0,
    at: '2026-12-17T10:00:00.000Z',
    lxp_owed: 40,
    lxp_taken: 40,
    rxp_owed: 25,
    rxp_taken: 25,
    rxp_returned: 0,
    exp_owed: 60,
    exp_taken: 60,
    level_before: 8,
    level_after: 7,
    season_id: 3,
    rank_before: { rank: 'saqr', sub_tier: 1, rank_xp: 110 },
    rank_after: { rank: 'salik', sub_tier: 3, rank_xp: 85 },
    pending: [],
  };

  it('BF69: the new reclaim fields come back to the page as the game sent them', async () => {
    const answer = {
      data: { flag: { flag_id: 'f1', reclaim: BF69_RECLAIM }, reclaim: BF69_RECLAIM },
    };
    game.post.mockResolvedValue(answer);
    game.get.mockResolvedValue({ data: { flag_id: 'f1', reclaim: BF69_RECLAIM } });
    for (const act of ['void', 'reclaim'] as const) {
      await expect(ctrl[act](req, 'f1', { reason: 'r' })).resolves.toBe(answer);
    }
    await expect(ctrl.flag(req, 'f1')).resolves.toEqual({
      data: { flag_id: 'f1', reclaim: BF69_RECLAIM },
    });
  });

  it('BF69: 503 REVERSAL_INCOMPLETE (saved, one part missing) keeps its status and code', async () => {
    const body = {
      code: 'REVERSAL_INCOMPLETE',
      message: 'The decision is saved, but not everything was taken back yet.',
    };
    for (const act of ['void', 'reclaim'] as const) {
      game.post.mockRejectedValueOnce(new HttpException(body, 503));
      const err: unknown = await ctrl[act](req, 'f1', { reason: 'r' }).catch(
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(503);
      expect((err as HttpException).getResponse()).toEqual(body);
    }
    game.post.mockRejectedValueOnce(new HttpException(body, 503));
    const suspend: unknown = await ctrl
      .suspend(req, 'f1', { reason: 'r', permanent: true })
      .catch((e: unknown) => e);
    expect((suspend as HttpException).getStatus()).toBe(503);
    expect((suspend as HttpException).getResponse()).toEqual(body);
  });

  it('reads need players:read; every decision is Admin only', () => {
    const reflector = new Reflector();
    const rule = (name: keyof AntiCheatController) =>
      reflector.getAllAndOverride<AccessRule>(ACCESS_KEY, [
        AntiCheatController.prototype[name] as () => unknown,
        AntiCheatController,
      ]);
    for (const read of ['layers', 'counts', 'flags', 'flag'] as const) {
      expect(rule(read)).toEqual({
        kind: 'area',
        area: 'players',
        level: 'read',
      });
    }
    for (const act of ['release', 'void', 'suspend', 'reclaim'] as const) {
      expect(rule(act)).toEqual({ kind: 'adminOnly' });
    }
  });
});
