import { BadRequestException } from '@nestjs/common';
import { LedgerAsset, WalletSource } from './types/wallet.type';
import { WalletService } from './wallet.service';

/**
 * BF69 (Anti-Cheat #12, #14): RC and LXP of a voided match go back through
 * `reclaim` ledger rows, never below 0 and never twice.
 */
describe('WalletService.takeBack (BF69)', () => {
  function setup(start: { totalRc?: number; totalXp?: number }) {
    const user = { totalRc: 0, totalXp: 0, ...start };
    const ledger = new Map<string, Record<string, unknown>>();
    const svc = Object.create(WalletService.prototype) as WalletService &
      Record<string, unknown>;
    const apply = jest.fn(async (p: any, direction: string) => {
      const field = p.currency === 'LXP' ? 'totalXp' : 'totalRc';
      if (p.amount > user[field]) throw new BadRequestException('insufficient');
      const balanceBefore = user[field];
      user[field] -= p.amount;
      const row = {
        amount: p.amount,
        balanceBefore,
        balanceAfter: user[field],
        source: p.source,
        direction,
      };
      ledger.set(p.idempotencyKey, row);
      return row;
    });
    Object.assign(svc, {
      apply,
      userService: { findByIdFullDoc: async () => ({ ...user }) },
      walletTrxnRepo: {
        findByIdempotencyKey: async (k: string) => ledger.get(k) ?? null,
      },
    });
    const take = (
      asset: LedgerAsset.RC | LedgerAsset.LXP,
      owed: number,
      taken = 0,
    ) =>
      svc.takeBack({
        userId: 'u1',
        asset,
        owed,
        taken,
        keyPrefix: `ac:f1:${asset}`,
        referenceType: 'anti_cheat_flag',
        referenceId: 'f1',
      });
    return { user, ledger, apply, take };
  }

  it('takes the amount once, as a reclaim debit', async () => {
    const t = setup({ totalRc: 100 });
    await expect(t.take(LedgerAsset.RC, 28)).resolves.toEqual({
      taken: 28,
      balanceBefore: 100,
      balanceAfter: 72,
    });
    expect([...t.ledger.entries()]).toEqual([
      [
        'ac:f1:RC:0',
        expect.objectContaining({
          amount: 28,
          source: WalletSource.RECLAIM,
          direction: 'DEBIT',
        }),
      ],
    ]);
  });

  it('a second call takes nothing, also when the first one’s answer was lost', async () => {
    const t = setup({ totalRc: 100 });
    await t.take(LedgerAsset.RC, 28);
    await expect(t.take(LedgerAsset.RC, 28)).resolves.toMatchObject({
      taken: 28,
    });
    await expect(t.take(LedgerAsset.RC, 28, 28)).resolves.toMatchObject({
      taken: 28,
    });
    expect(t.user.totalRc).toBe(72);
    expect(t.apply).toHaveBeenCalledTimes(1);
  });

  it('never below 0: the rest is taken by a later call', async () => {
    const t = setup({ totalRc: 10 });
    await expect(t.take(LedgerAsset.RC, 28)).resolves.toMatchObject({
      taken: 10,
      balanceAfter: 0,
    });
    await expect(t.take(LedgerAsset.RC, 28, 10)).resolves.toMatchObject({
      taken: 10,
    });
    t.user.totalRc = 50;
    await expect(t.take(LedgerAsset.RC, 28, 10)).resolves.toMatchObject({
      taken: 28,
    });
    expect(t.user.totalRc).toBe(32);
    expect([...t.ledger.keys()]).toEqual(['ac:f1:RC:0', 'ac:f1:RC:10']);
  });

  it('RC spent between the read and the debit: takes what is left', async () => {
    const t = setup({ totalRc: 100 });
    t.apply.mockImplementationOnce(async () => {
      t.user.totalRc = 5;
      throw new BadRequestException('insufficient');
    });
    await expect(t.take(LedgerAsset.RC, 28)).resolves.toMatchObject({
      taken: 5,
    });
    expect(t.user.totalRc).toBe(0);
  });

  it('LXP goes the same way and leaves RC alone', async () => {
    const t = setup({ totalRc: 7, totalXp: 60 });
    await expect(t.take(LedgerAsset.LXP, 93)).resolves.toEqual({
      taken: 60,
      balanceBefore: 60,
      balanceAfter: 0,
    });
    expect(t.user).toEqual({ totalRc: 7, totalXp: 0 });
  });

  it('nothing owed → no ledger row', async () => {
    const t = setup({ totalRc: 100 });
    await expect(t.take(LedgerAsset.RC, 0)).resolves.toEqual({
      taken: 0,
      balanceBefore: null,
      balanceAfter: null,
    });
    expect(t.ledger.size).toBe(0);
  });

  it('a database error is not swallowed', async () => {
    const t = setup({ totalRc: 100 });
    t.apply.mockRejectedValueOnce(new Error('mongo down'));
    await expect(t.take(LedgerAsset.RC, 28)).rejects.toThrow('mongo down');
  });
});
