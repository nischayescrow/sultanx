import { UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import type { GameApiService } from '@/modules/game-api/game-api.service';
import type { AuthService } from '@/modules/auth/auth.service';
import type { UserService } from '@/modules/user/user.service';
import { AbAdminController } from './ab-admin.controller';
import { AbAdminProxyService } from './ab-admin.service';

/** M26 §65 M1 / M2: A/B governance pass-through. */
describe('A/B governance proxy', () => {
  const req = {
    headers: { authorization: 'Bearer t' },
    user: { id: 'u1' },
  } as unknown as Request;
  const game = {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
  };
  const users = {
    findBriefByIds: jest
      .fn()
      .mockResolvedValue([
        { id: 'a1', firstName: 'Bilkesh', lastName: '', playerId: 'P1' },
      ]),
  };
  const auth = { assertPassword: jest.fn() };
  const proxy = new AbAdminProxyService(
    game as unknown as GameApiService,
    users as unknown as UserService,
  );
  const ctrl = new AbAdminController(proxy, auth as unknown as AuthService);

  beforeEach(() => jest.clearAllMocks());

  it('reads add the staff name next to approver and decider ids', async () => {
    game.get.mockResolvedValue({
      data: {
        experiments: [
          {
            exp_id: 'EX-001',
            spec: { approvals: [{ by: 'a1', role: 'LEAD' }] },
            decision: { decided_by: 'zz' },
          },
        ],
      },
    });
    const res = (await ctrl.list(req)) as {
      data: {
        experiments: Array<{
          spec: { approvals: Array<Record<string, string>> };
          decision: Record<string, string>;
        }>;
      };
    };
    expect(game.get).toHaveBeenCalledWith('/ab/admin/experiments', 'Bearer t');
    const e = res.data.experiments[0];
    expect(e.spec.approvals[0].by_name).toBe('Bilkesh');
    expect(e.decision.decided_by_name).toBe('Unknown');
  });

  it('a verdict re-asks the password and never forwards it', async () => {
    game.post.mockResolvedValue({ data: {} });
    await ctrl.review(req, 'EX-001', {
      decision: 'approve',
      comment: 'ok',
      password: 'pw',
    });
    expect(auth.assertPassword).toHaveBeenCalledWith(req.user, 'pw');
    expect(game.post).toHaveBeenCalledWith(
      '/ab/admin/experiments/EX-001/approvals',
      'Bearer t',
      { decision: 'approve', comment: 'ok' },
    );
  });

  it('a wrong password stops the verdict before the game is called', async () => {
    auth.assertPassword.mockRejectedValueOnce(new UnauthorizedException());
    await expect(
      ctrl.review(req, 'EX-001', {
        decision: 'reject',
        comment: '',
        password: 'bad',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(game.post).not.toHaveBeenCalled();
  });

  it('ids in paths are encoded; decisions search is forwarded', async () => {
    game.put.mockResolvedValue({ data: {} });
    game.get.mockResolvedValue({ data: [] });
    await ctrl.updateRule(req, 'srm/../x', { threshold: 'a', action: 'b' });
    expect(game.put.mock.calls[0][0]).toBe(
      '/ab/admin/autostop-rules/srm%2F..%2Fx',
    );
    await ctrl.decisions(req, ' banner copy ');
    expect(game.get).toHaveBeenCalledWith(
      '/ab/admin/decisions?q=banner%20copy',
      'Bearer t',
    );
  });
  it('BF34a #15: submitted_by gets a name; rollout is forwarded as sent', async () => {
    game.get.mockResolvedValue({
      data: { spec: { submitted_by: 'a1', submitted_at: '2027-01-01' } },
    });
    const res = (await ctrl.detail(req, 'EX-017')) as {
      data: { spec: Record<string, string> };
    };
    expect(res.data.spec.submitted_by_name).toBe('Bilkesh');

    game.post.mockResolvedValue({ data: {} });
    const body = { action: 'promote', winner_variant_id: 'B', reason: 'ship' };
    await ctrl.rollout(req, 'EX-017', body);
    expect(game.post).toHaveBeenCalledWith(
      '/ab/admin/experiments/EX-017/rollout',
      'Bearer t',
      body,
    );
  });
});
