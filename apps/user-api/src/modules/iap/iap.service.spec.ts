import { Types } from 'mongoose';
import { IAP_DEFAULTS } from '../config/keys/iap.schema';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { InboxMessageType } from '../inbox/types/inbox.types';
import { LedgerAsset, WalletSource } from '../wallet/types/wallet.type';
import { Logger } from '@nestjs/common';
import {
  IapService,
  obfuscatedAccountIdFor,
  storePurchaseRefusal,
} from './iap.service';
import {
  IapPurchaseStatus,
  type IapPurchase,
} from './schemas/iap-purchase.schema';
import { FakeReceiptValidator } from './validators/fake.validator';

jest.mock('@/common/mongo/transaction.util', () => ({
  isMongoTransactionsEnabled: jest.fn(() => true),
  runInMongoTransaction: jest.fn((_c: unknown, fn: (s: unknown) => unknown) =>
    fn({ id: 'session' }),
  ),
}));

const USER = new Types.ObjectId().toHexString();
const OTHER = new Types.ObjectId().toHexString();
const PLAYER_ID = '4821937465';

type Row = IapPurchase & { _id: Types.ObjectId };

function setup(
  opts: { linked?: boolean; rg?: number; testAccount?: boolean } = {},
) {
  const rows = new Map<string, Row>();
  const repo = {
    findByToken: jest.fn((_p: string, token: string) =>
      Promise.resolve(rows.get(token) ?? null),
    ),
    createPending: jest.fn((d: Record<string, unknown>) => {
      if (rows.has(d.purchaseToken as string)) return Promise.resolve(null);
      const row = {
        ...d,
        _id: new Types.ObjectId(),
        userId: new Types.ObjectId(d.userId as string),
        status: IapPurchaseStatus.PENDING,
      } as unknown as Row;
      rows.set(row.purchaseToken, row);
      return Promise.resolve(row);
    }),
    update: jest.fn((id: string, patch: Partial<Row>) => {
      for (const [k, v] of rows) {
        if (String(v._id) === id) {
          const next = { ...v, ...patch };
          rows.set(k, next);
          return Promise.resolve(next);
        }
      }
      return Promise.resolve(null);
    }),
    findGrantedByTokens: jest.fn((_p: string, tokens: string[]) =>
      Promise.resolve(
        tokens
          .map((t) => rows.get(t))
          .filter((r) => r?.status === IapPurchaseStatus.GRANTED),
      ),
    ),
    countSettled: jest.fn(() =>
      Promise.resolve(
        [...rows.values()].filter((r) => r.status !== IapPurchaseStatus.PENDING)
          .length,
      ),
    ),
    findUnacknowledged: jest.fn(() => Promise.resolve([])),
    findRefundedSince: jest.fn((userId: string, since: Date) =>
      Promise.resolve(
        [...rows.values()].filter(
          (r) =>
            String(r.userId) === userId &&
            r.status === IapPurchaseStatus.REFUNDED &&
            r.refundedAt! >= since,
        ),
      ),
    ),
  };
  const bal = { rc: 340, rg: opts.rg ?? 0 };
  const keys = new Set<string>();
  const wallet = {
    grant: jest.fn(
      (p: { asset: LedgerAsset; amount: number; idempotencyKey: string }) => {
        const replay = keys.has(p.idempotencyKey);
        if (!replay) {
          keys.add(p.idempotencyKey);
          if (p.asset === LedgerAsset.RG) bal.rg += p.amount;
          if (p.asset === LedgerAsset.RC) bal.rc += p.amount;
        }
        return Promise.resolve({
          transactionId: 'tx-' + p.idempotencyKey.slice(-6),
          idempotentReplay: replay,
        });
      },
    ),
    // M18b: a refund takes the full RG; the balance may go below zero.
    clawbackRg: jest.fn((p: { amount: number; idempotencyKey: string }) => {
      if (!keys.has(p.idempotencyKey)) {
        keys.add(p.idempotencyKey);
        bal.rg -= p.amount;
      }
      return Promise.resolve({
        transactionId: 'tx-void',
        balanceAfter: bal.rg,
      });
    }),
    findTransactionByIdempotencyKey: jest.fn((k: string) =>
      Promise.resolve(keys.has(k) ? { balanceAfter: bal.rg } : null),
    ),
    debitInSession: jest.fn(),
    applyDebit: jest.fn(),
    afterGrantCommit: jest.fn(() => Promise.resolve()),
    getBalances: jest.fn(() =>
      Promise.resolve({ data: { totalRc: bal.rc, totalRg: bal.rg } }),
    ),
  };
  const validator = new FakeReceiptValidator(() => true);
  const providers = {
    findActiveByUserId: jest.fn(() =>
      Promise.resolve(
        opts.linked === false
          ? [{ authType: AuthType.GUEST }]
          : [{ authType: AuthType.GUEST }, { authType: AuthType.GOOGLE }],
      ),
    ),
  };
  const users = {
    getPlayerIdByUserId: jest.fn(() => Promise.resolve(PLAYER_ID)),
  };
  const inbox = {
    write: jest.fn(() => Promise.resolve({ id: 'm1', created: true })),
  };
  const analytics = { emit: jest.fn() };
  const redis = {
    tryLock: jest.fn(() => Promise.resolve(true)),
    unlock: jest.fn(() => Promise.resolve(true)),
  };
  const config = { get: jest.fn(() => Promise.resolve(IAP_DEFAULTS)) };
  const flags = new Map<string, { refunds90d: number; status: string }>();
  const reviewFlags = {
    flag: jest.fn((f: { userId: string; refunds90d: number }) => {
      const before = flags.get(f.userId) ?? null;
      flags.set(f.userId, { refunds90d: f.refunds90d, status: 'open' });
      return Promise.resolve(before);
    }),
  };
  const audit = { record: jest.fn(() => Promise.resolve()) };
  const svc = new IapService(
    {} as never,
    repo as never,
    validator,
    config as never,
    wallet as never,
    providers as never,
    users as never,
    inbox as never,
    analytics as never,
    redis as never,
    reviewFlags as never,
    audit as never,
    // M19: membership (+10 % RG) and refunded subscription orders.
    {
      vipActive: jest.fn(() => Promise.resolve(false)),
      voidOrders: jest.fn(() => Promise.resolve(0)),
    } as never,
    // M26d: the test-account lookup.
    {
      isTest: jest.fn(() => Promise.resolve(opts.testAccount === true)),
    } as never,
  );
  return {
    svc,
    repo,
    wallet,
    validator,
    inbox,
    analytics,
    redis,
    rows,
    bal,
    flags,
    reviewFlags,
    audit,
  };
}

const buy = (token = 'fake.rg_999.order0001', productId = 'rg_999') => ({
  productId,
  purchaseToken: token,
});

describe('M26d storePurchaseRefusal (Customer Support #21)', () => {
  it.each([
    [true, false, false, 'test_account_real_purchase'],
    [true, false, true, 'test_account_real_purchase'],
    [true, true, false, null],
    [true, true, true, null],
    [false, false, false, null],
    [false, true, false, 'test_purchase_refused'],
    [false, true, true, null],
  ])(
    'test account %s, tester purchase %s, allow %s → %s',
    (testAccount, testPurchase, allowTestPurchases, expected) => {
      expect(
        storePurchaseRefusal({ testAccount, testPurchase, allowTestPurchases }),
      ).toBe(expected);
    },
  );
});

describe('M18 IapService', () => {
  it('packs: the ladder from config, no price, guest gate flag', async () => {
    const { svc } = setup({ linked: false });
    const { data } = await svc.packs(USER);
    expect(data.accountLinked).toBe(false);
    expect(data.obfuscatedAccountId).toBeNull();
    expect(data.packs.map((p) => [p.name, p.rg, p.bonusPct, p.flag])).toEqual([
      ['Handful', 100, 0, null],
      ['Pouch', 550, 9, null],
      ['Sack', 1200, 19, 'popular'],
      ['Chest', 2600, 29, null],
      ['Hoard', 7000, 39, null],
      ['Treasury', 15000, 49, 'best_value'],
    ]);
    // RG per $ and USD never reach the client.
    expect(JSON.stringify(data)).not.toMatch(/usd|per_?\$|9\.99/i);
    data.packs.forEach((p) => expect(p.vipBonusRg).toBe(0));
  });

  it('BF12 receipt: a VIP Captain gets the VIP +10 % as vip_bonus_rg; rg_amount is the total; bonus_rg is the pack bonus', async () => {
    const { svc, wallet, bal, inbox } = setup();
    jest
      .spyOn(svc as unknown as { isVip: () => Promise<boolean> }, 'isVip')
      .mockResolvedValue(true);
    await svc.verifyGoogle(USER, buy());
    // the credit is the pack RG + the VIP bonus (unchanged by BF12); RC never
    expect(wallet.grant).toHaveBeenCalledWith(
      expect.objectContaining({ asset: LedgerAsset.RG, amount: 1320 }),
      { id: 'session' },
    );
    expect(bal).toEqual({ rc: 340, rg: 1320 });
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.RECEIPT,
        vars: expect.objectContaining({
          rg_amount: '1,320',
          bonus_rg: '191',
          vip_bonus_rg: '120',
          balance_rg: '1,320',
        }) as unknown,
      }),
    );
  });

  it('BF12 receipt: an iap config saved before bonus_rg uses the pack id default', async () => {
    const { svc, inbox } = setup();
    const old = {
      ...IAP_DEFAULTS,
      packs: IAP_DEFAULTS.packs.map(({ bonus_rg: _b, ...p }) => p),
    };
    (
      svc as unknown as { config: { get: jest.Mock } }
    ).config.get.mockResolvedValue(old);
    await svc.verifyGoogle(USER, buy());
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.RECEIPT,
        vars: expect.objectContaining({
          bonus_rg: '191',
          vip_bonus_rg: '0',
        }) as unknown,
      }),
    );
  });

  it('linked Captain gets the billing account hash', async () => {
    const { svc } = setup();
    const { data } = await svc.packs(USER);
    expect(data.obfuscatedAccountId).toBe(obfuscatedAccountIdFor(PLAYER_ID));
  });

  it('a valid receipt grants the pack RG once through the ledger (source iap); RC untouched', async () => {
    const { svc, wallet, bal, inbox, analytics } = setup();
    const res = await svc.verifyGoogle(USER, buy());
    expect(res.data).toMatchObject({
      productId: 'rg_999',
      packId: 'sack',
      status: IapPurchaseStatus.GRANTED,
      rgGranted: 1200,
      replayed: false,
      balances: { rc: 340, rg: 1200 },
    });
    expect(wallet.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        asset: LedgerAsset.RG,
        amount: 1200,
        source: WalletSource.IAP,
      }),
      { id: 'session' },
    );
    expect(wallet.afterGrantCommit).toHaveBeenCalledWith(USER, [
      LedgerAsset.RG,
    ]);
    // Currency System #7 (GDD 2026-11-25): the pack's own Bonus RG, the VIP
    // +10 % (0: not VIP), the total received.
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.RECEIPT,
        template: 'rg_pack',
        vars: {
          pack_name: { en: 'Sack', ar: null },
          rg_amount: '1,200',
          bonus_rg: '191',
          vip_bonus_rg: '0',
          price: '$9.99',
          store: 'Google Play',
          order_id: 'FAKE.order0001',
          date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as unknown,
          balance_rg: '1,200',
        },
      }),
    );
    expect(analytics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'iap_purchase',
        params: expect.objectContaining({
          sku: 'rg_999',
          pillar: 'rg_pack',
          usd: 9.99,
          rg_granted: 1200,
          is_first: true,
        }) as unknown,
      }),
    );

    const again = await svc.verifyGoogle(USER, buy());
    expect(again.data).toMatchObject({ replayed: true, rgGranted: 1200 });
    expect(bal).toEqual({ rc: 340, rg: 1200 });
    expect(wallet.grant).toHaveBeenCalledTimes(1);
    wallet.grant.mock.calls.forEach(([p]) =>
      expect(p.asset).not.toBe(LedgerAsset.RC),
    );
  });

  it('acknowledges the purchase on the store after the grant', async () => {
    const { svc, validator } = setup();
    await svc.verifyGoogle(USER, buy());
    expect(validator.acknowledged.has(buy().purchaseToken)).toBe(true);
  });

  it('an unlinked guest is blocked (403 guest_must_link), nothing granted', async () => {
    const { svc, wallet } = setup({ linked: false });
    await expect(svc.verifyGoogle(USER, buy())).rejects.toMatchObject({
      status: 403,
      response: { code: 'guest_must_link' },
    });
    expect(wallet.grant).not.toHaveBeenCalled();
  });

  it('invalid / cancelled / pending / test / unknown product: refused, no RG', async () => {
    const { svc, wallet } = setup();
    await expect(
      svc.verifyGoogle(USER, buy('fake.rg_099.order0002', 'rg_999')),
    ).rejects.toMatchObject({ response: { code: 'purchase_invalid' } });
    await expect(
      svc.verifyGoogle(USER, buy('fake-cancelled.rg_999.order0003')),
    ).rejects.toMatchObject({ response: { code: 'purchase_invalid' } });
    await expect(
      svc.verifyGoogle(USER, buy('fake-pending.rg_999.order0004')),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'purchase_pending' },
    });
    await expect(
      svc.verifyGoogle(USER, buy('fake-test.rg_999.order0005')),
    ).rejects.toMatchObject({ response: { code: 'test_purchase_refused' } });
    await expect(
      svc.verifyGoogle(USER, buy('fake.rg_0001.order0006', 'rg_0001')),
    ).rejects.toMatchObject({ response: { code: 'unknown_product' } });
    expect(wallet.grant).not.toHaveBeenCalled();
  });

  it('M26d: a test account may not make a real purchase (403), nothing granted; the flag stays', async () => {
    const { svc, wallet, repo } = setup({ testAccount: true });
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    await expect(svc.verifyGoogle(USER, buy())).rejects.toMatchObject({
      status: 403,
      response: { code: 'test_account_real_purchase' },
    });
    expect(repo.createPending).not.toHaveBeenCalled();
    expect(wallet.grant).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      'IAP_REAL_PURCHASE_ON_TEST_ACCOUNT product=rg_999',
    );
    warn.mockRestore();
  });

  it('M26d: a test account may make a license-tester purchase (even with IAP_ALLOW_TEST_PURCHASES off)', async () => {
    const saved = process.env.IAP_ALLOW_TEST_PURCHASES;
    delete process.env.IAP_ALLOW_TEST_PURCHASES;
    try {
      const { svc, wallet, repo } = setup({ testAccount: true });
      const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      const res = await svc.verifyGoogle(
        USER,
        buy('fake-test.rg_999.order0009'),
      );
      expect(res.data).toMatchObject({ rgGranted: 1200 });
      expect(wallet.grant).toHaveBeenCalledTimes(1);
      // Maulik §88 Q6: the normal product grant, stored and logged as a test purchase.
      expect(repo.createPending).toHaveBeenCalledWith(
        expect.objectContaining({ isTest: true }),
      );
      expect(log).toHaveBeenCalledWith(
        'IAP_TEST_PURCHASE_ON_TEST_ACCOUNT product=rg_999',
      );
      log.mockRestore();
    } finally {
      if (saved === undefined) delete process.env.IAP_ALLOW_TEST_PURCHASES;
      else process.env.IAP_ALLOW_TEST_PURCHASES = saved;
    }
  });

  it('Maulik §88 Q6: an unflagged account + license tester + setting off is refused, nothing granted', async () => {
    const saved = process.env.IAP_ALLOW_TEST_PURCHASES;
    delete process.env.IAP_ALLOW_TEST_PURCHASES;
    try {
      const { svc, wallet, repo } = setup({ testAccount: false });
      await expect(
        svc.verifyGoogle(USER, buy('fake-test.rg_999.order0010')),
      ).rejects.toMatchObject({ response: { code: 'test_purchase_refused' } });
      expect(repo.createPending).not.toHaveBeenCalled();
      expect(wallet.grant).not.toHaveBeenCalled();
    } finally {
      if (saved === undefined) delete process.env.IAP_ALLOW_TEST_PURCHASES;
      else process.env.IAP_ALLOW_TEST_PURCHASES = saved;
    }
  });

  it('a token used by another Captain is refused (409 token_used)', async () => {
    const { svc } = setup();
    await svc.verifyGoogle(USER, buy());
    await expect(svc.verifyGoogle(OTHER, buy())).rejects.toMatchObject({
      status: 409,
      response: { code: 'token_used' },
    });
  });

  it('a second verify while one runs answers verify_busy', async () => {
    const { svc, redis } = setup();
    redis.tryLock.mockResolvedValueOnce(false);
    await expect(svc.verifyGoogle(USER, buy())).rejects.toMatchObject({
      response: { code: 'verify_busy' },
    });
  });

  it('a grant that fails leaves the record pending; the retry finishes it once', async () => {
    const { svc, wallet, rows, bal } = setup();
    wallet.grant.mockRejectedValueOnce(new Error('mongo down'));
    await expect(svc.verifyGoogle(USER, buy())).rejects.toMatchObject({
      status: 500,
      response: { code: 'grant_failed' },
    });
    expect(rows.get(buy().purchaseToken)?.status).toBe(
      IapPurchaseStatus.PENDING,
    );
    const res = await svc.verifyGoogle(USER, buy());
    expect(res.data).toMatchObject({ replayed: false, rgGranted: 1200 });
    expect(bal.rg).toBe(1200);
  });

  it('refund: RG taken back, record refunded, Inbox refund note (NT-018); idempotent', async () => {
    const { svc, validator, inbox, bal, rows } = setup();
    await svc.verifyGoogle(USER, buy());
    validator.voidToken(buy().purchaseToken);
    expect(await svc.reconcileVoided(new Date(Date.now() - 60_000))).toBe(1);
    expect(bal).toEqual({ rc: 340, rg: 0 });
    expect(rows.get(buy().purchaseToken)).toMatchObject({
      status: IapPurchaseStatus.REFUNDED,
      clawbackRg: 1200,
    });
    expect(rows.get(buy().purchaseToken)?.owedRg).toBeUndefined();
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.REFUND,
        template: 'rg_pack',
        vars: {
          store: 'Google Play',
          pack_name: { en: 'Sack', ar: null },
          rg_amount: '1,200',
          balance_rg: '0',
          order_id: 'FAKE.order0001',
        },
      }),
    );
    expect(await svc.voidTokens([buy().purchaseToken])).toBe(0);
    expect(bal.rg).toBe(0);
    // A refunded token replays as refunded; nothing granted again.
    const again = await svc.verifyGoogle(USER, buy());
    expect(again.data).toMatchObject({
      status: IapPurchaseStatus.REFUNDED,
      replayed: true,
    });
    expect(bal.rg).toBe(0);
  });

  it('M18b: refund after the RG was spent takes the full RG; the balance goes negative (Ashish 2026-11-23)', async () => {
    const { svc, bal, rows, inbox, wallet } = setup();
    await svc.verifyGoogle(USER, buy());
    bal.rg = 200; // 1,000 RG already spent (the items stay)
    await svc.voidTokens([buy().purchaseToken]);
    expect(bal.rg).toBe(-1000);
    expect(wallet.clawbackRg).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 1200,
        source: WalletSource.IAP,
        referenceType: 'iap_refund',
      }),
      { id: 'session' },
    );
    expect(rows.get(buy().purchaseToken)).toMatchObject({
      status: IapPurchaseStatus.REFUNDED,
      clawbackRg: 1200,
    });
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.REFUND,
        template: 'rg_pack_negative',
        vars: expect.objectContaining({
          rg_amount: '1,200',
          balance_rg: '-1,000',
        }) as unknown,
      }),
    );
    // The next pack fills the gap first: a normal credit on a negative balance.
    const next = await svc.verifyGoogle(USER, buy('fake.rg_999.order0009'));
    expect(next.data.balances.rg).toBe(200);
    expect(bal).toEqual({ rc: 340, rg: 200 });
  });

  it('M18b: 2 refunds in 90 days flag the account for review (flag + audit row); 1 does not', async () => {
    const { svc, audit, reviewFlags, flags } = setup();
    await svc.verifyGoogle(USER, buy('fake.rg_099.order0101', 'rg_099'));
    await svc.verifyGoogle(USER, buy('fake.rg_099.order0102', 'rg_099'));
    await svc.verifyGoogle(USER, buy('fake.rg_099.order0103', 'rg_099'));
    await svc.voidTokens(['fake.rg_099.order0101']);
    expect(reviewFlags.flag).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();

    await svc.voidTokens(['fake.rg_099.order0102']);
    expect(flags.get(USER)).toEqual({ refunds90d: 2, status: 'open' });
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        target: `iap_review:${USER}`,
        before: null,
        after: expect.objectContaining({
          status: 'open',
          refunds_90d: 2,
        }) as unknown,
      }),
    );

    // A third refund: the count grows, another audit row.
    await svc.voidTokens(['fake.rg_099.order0103']);
    expect(flags.get(USER)?.refunds90d).toBe(3);
    expect(audit.record).toHaveBeenCalledTimes(2);
  });

  it('M18b: refunds more than 90 days apart do not flag', async () => {
    const { svc, rows, reviewFlags } = setup();
    await svc.verifyGoogle(USER, buy('fake.rg_099.order0201', 'rg_099'));
    await svc.verifyGoogle(USER, buy('fake.rg_099.order0202', 'rg_099'));
    await svc.voidTokens(['fake.rg_099.order0201']);
    const old = rows.get('fake.rg_099.order0201')!;
    rows.set('fake.rg_099.order0201', {
      ...old,
      refundedAt: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
    });
    await svc.voidTokens(['fake.rg_099.order0202']);
    expect(reviewFlags.flag).not.toHaveBeenCalled();
  });
});
