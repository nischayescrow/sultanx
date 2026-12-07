import type { Request } from 'express';
import type { GameApiService } from '@/modules/game-api/game-api.service';
import { NotifController } from './notif.controller';

const AUTH = 'Bearer staff-token';
const req = { headers: { authorization: AUTH } } as unknown as Request;

function setup() {
  const game = {
    get: jest.fn(async () => ({ data: 'ok' })),
    post: jest.fn(async () => ({ data: 'ok' })),
    patch: jest.fn(async () => ({ data: 'ok' })),
    delete: jest.fn(async () => ({ data: 'ok' })),
  };
  return {
    game,
    controller: new NotifController(game as unknown as GameApiService),
  };
}

describe('NotifController (ADM-22…29 → DriftGame /v1/admin)', () => {
  it('forwards reads with the staff token and the query string', async () => {
    const { game, controller } = setup();
    await controller.campaigns(req, {
      status: 'in_review',
      limit: 100,
      nt: '',
    });
    await controller.schedule(req, { month: '2026-12' });
    await controller.capsPreview(req, { segment_id: 'SG-01' });
    await controller.experiments(req);
    expect(game.get.mock.calls).toEqual([
      ['/v1/admin/campaigns?status=in_review&limit=100', AUTH],
      ['/v1/admin/notif/schedule?month=2026-12', AUTH],
      ['/v1/admin/campaigns/caps-preview?segment_id=SG-01', AUTH],
      ['/v1/admin/notif/experiments', AUTH],
    ]);
  });

  it('forwards campaign and template actions to their game routes', async () => {
    const { game, controller } = setup();
    await controller.campaignAction(req, 'c1', 'approve', { password: 'pw' });
    await controller.templateAction(req, 't1', 'submit', {});
    await controller.killSwitch(req, {
      scope: 'global',
      enabled: false,
      reason: 'incident',
      password: 'pw',
    });
    expect(game.post.mock.calls).toEqual([
      ['/v1/admin/campaigns/c1/approve', AUTH, { password: 'pw' }],
      ['/v1/admin/templates/t1/submit', AUTH, {}],
      [
        '/v1/admin/killswitch',
        AUTH,
        { scope: 'global', enabled: false, reason: 'incident', password: 'pw' },
      ],
    ]);
  });

  it('encodes path segments so an id cannot change the game route', async () => {
    const { game, controller } = setup();
    await controller.campaign(req, '../killswitch');
    await controller.removeTestDevice(req, 'a/b');
    expect(game.get).toHaveBeenCalledWith(
      '/v1/admin/campaigns/..%2Fkillswitch',
      AUTH,
    );
    expect(game.delete).toHaveBeenCalledWith(
      '/v1/admin/test-devices/a%2Fb',
      AUTH,
    );
  });

  it('patches a draft campaign', async () => {
    const { game, controller } = setup();
    await controller.updateCampaign(req, 'c1', { name: 'x' });
    expect(game.patch).toHaveBeenCalledWith('/v1/admin/campaigns/c1', AUTH, {
      name: 'x',
    });
  });
});
