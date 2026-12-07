import { Reflector } from '@nestjs/core';
import { ACCESS_KEY } from '@/common/access/access.decorators';
import { TestAccountsController } from './test-accounts.controller';

describe('TestAccountsController (M26d)', () => {
  const game = {
    get: jest.fn().mockResolvedValue({ ok: true }),
    post: jest.fn().mockResolvedValue({ ok: true }),
  };
  const controller = new TestAccountsController(game as never);
  const req = { headers: { authorization: 'Bearer staff' } } as never;
  const rule = (name: keyof TestAccountsController) =>
    new Reflector().get(ACCESS_KEY, TestAccountsController.prototype[name]);

  beforeEach(() => jest.clearAllMocks());

  it('forwards status and the item list with the staff token', async () => {
    await controller.status(req, 'u/1');
    expect(game.get).toHaveBeenCalledWith(
      '/admin/qa/test-accounts/u%2F1',
      'Bearer staff',
    );
    await controller.giftItems(req);
    expect(game.get).toHaveBeenCalledWith('/admin/qa/gift-items', 'Bearer staff');
  });

  it('forwards only the known gift fields', async () => {
    await controller.gift(req, 'u1', {
      rc: 10,
      rg: 5,
      lxp: 4900,
      itemId: 'DEC-041',
      reason: 'TC-120',
      idempotencyKey: 'abcd1234',
      extra: 'dropped',
    });
    expect(game.post).toHaveBeenCalledWith(
      '/admin/qa/test-accounts/u1/gifts',
      'Bearer staff',
      {
        rc: 10,
        rg: 5,
        lxp: 4900,
        itemId: 'DEC-041',
        reason: 'TC-120',
        idempotencyKey: 'abcd1234',
      },
    );
  });

  it('the switch is ADMIN-only; gifts need testAccounts write', () => {
    expect(rule('setFlag')).toEqual({ kind: 'adminOnly' });
    expect(rule('gift')).toEqual({ kind: 'area', area: 'testAccounts', level: 'write' });
    expect(rule('status')).toEqual({ kind: 'area', area: 'testAccounts', level: 'read' });
  });
});
