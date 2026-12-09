import { Types } from 'mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { WalletService } from './wallet.service';
import { UserService } from '../user/user.service';
import { WalletTransactionRepository } from './repositories/wallet-transaction.repository';
import { DailyCounterRepository } from './repositories/daily-counter.repository';
import { ProsperityService } from '../config/prosperity.service';
import { ClockService } from '../clock/clock.service';
import { RemoteConfigService } from '../config/config.service';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { AdminAuditService } from '../admin-audit/admin-audit.service';
import {
  WalletCurrency,
  WalletSource,
  WalletTrxnDirection,
} from './types/wallet.type';
import {
  insufficientBalanceError,
  isRgNegativeError,
  RG_NEGATIVE,
} from './rg-negative';
import {
  StorePurchaseService,
  type SpendDraft,
} from '../store/purchase/store-purchase.service';

jest.mock('@/common/mongo/transaction.util', () => ({
  isMongoTransactionsEnabled: jest.fn(() => false),
  runInMongoTransaction: jest.fn((_c: unknown, fn: (s: unknown) => unknown) =>
    fn({ id: 'session' }),
  ),
}));

const USER = new Types.ObjectId().toHexString();

/**
 * M18b (Ashish 2026-11-23): a refunded pack may take RG below zero; while it
 * is, every RG spend is refused with `RG_NEGATIVE`; RC is not affected.
 */
describe('M18b negative RG', () => {
  let wallet: WalletService;
  const users = {
    getWalletBalances: jest.fn(),
    adjustWalletCurrency: jest.fn(),
    syncCanonicalUserCache: jest.fn(),
  };
  const ledger = {
    findByIdempotencyKey: jest.fn(),
    create: jest.fn(),
    runInTransaction: jest.fn(),
  };
  const row = (o: Record<string, unknown>) => ({
    _id: 'tx-1',
    currency: WalletCurrency.RG,
    direction: WalletTrxnDirection.DEBIT,
    ...o,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    ledger.findByIdempotencyKey.mockResolvedValue(null);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WalletService,
        { provide: UserService, useValue: users },
        { provide: WalletTransactionRepository, useValue: ledger },
        { provide: DailyCounterRepository, useValue: {} },
        { provide: ProsperityService, useValue: {} },
        ClockService,
        { provide: RemoteConfigService, useValue: {} },
        { provide: ServerAnalyticsService, useValue: { emit: jest.fn() } },
        { provide: AdminAuditService, useValue: { record: jest.fn() } },
      ],
    }).compile();
    wallet = module.get(WalletService);
  });

  describe('clawbackRg (refund debit)', () => {
    const refund = {
      userId: USER,
      currency: WalletCurrency.RG,
      amount: 1200,
      source: WalletSource.IAP,
      referenceType: 'iap_refund',
      referenceId: 'p1',
      idempotencyKey: 'iap:void:google:abc',
    };

    it('takes the full RG even when it goes below zero (allowNegative)', async () => {
      users.adjustWalletCurrency.mockResolvedValue({
        balanceBefore: 200,
        balanceAfter: -1000,
      });
      ledger.create.mockImplementation((r: Record<string, unknown>) =>
        Promise.resolve(row(r)),
      );
      const res = await wallet.clawbackRg(refund);
      expect(users.adjustWalletCurrency).toHaveBeenCalledWith(
        USER,
        'RG',
        -1200,
        undefined,
        { allowNegative: true },
      );
      expect(res).toMatchObject({
        amount: 1200,
        balanceBefore: 200,
        balanceAfter: -1000,
        direction: WalletTrxnDirection.DEBIT,
        idempotentReplay: false,
      });
    });

    it('a replay of the same key changes nothing', async () => {
      ledger.findByIdempotencyKey.mockResolvedValue(
        row({
          userId: USER,
          amount: 1200,
          balanceBefore: 0,
          balanceAfter: -1200,
        }),
      );
      const res = await wallet.clawbackRg(refund);
      expect(res.idempotentReplay).toBe(true);
      expect(users.adjustWalletCurrency).not.toHaveBeenCalled();
    });

    it('only an RG pack refund may go below zero', async () => {
      for (const bad of [
        { ...refund, currency: WalletCurrency.RC },
        { ...refund, source: WalletSource.STORE },
        { ...refund, referenceType: 'store_order' },
        { ...refund, idempotencyKey: undefined },
      ]) {
        await expect(wallet.clawbackRg(bad)).rejects.toMatchObject({
          response: { code: 'CLAWBACK_NOT_ALLOWED' },
        });
      }
      expect(users.adjustWalletCurrency).not.toHaveBeenCalled();
    });
  });

  describe('debits while RG < 0', () => {
    const debit = (currency: WalletCurrency, amount = 100) => ({
      userId: USER,
      currency,
      amount,
      source: WalletSource.AUCTION,
      idempotencyKey: `k-${currency}-${amount}`,
    });

    it('an RG debit (e.g. an auction bid) is refused with RG_NEGATIVE', async () => {
      users.adjustWalletCurrency.mockResolvedValue(null); // the floor check refuses
      users.getWalletBalances.mockResolvedValue({
        totalRc: 500,
        totalRg: -250,
      });
      await expect(
        wallet.applyDebit(debit(WalletCurrency.RG)),
      ).rejects.toMatchObject({
        status: 400,
        response: { code: RG_NEGATIVE, balance: -250 },
      });
      expect(ledger.create).not.toHaveBeenCalled();
    });

    it('debitInSession (M17 pipeline) answers RG_NEGATIVE too', async () => {
      users.adjustWalletCurrency.mockResolvedValue(null);
      users.getWalletBalances.mockResolvedValue({ totalRc: 500, totalRg: -1 });
      await expect(
        wallet.debitInSession(debit(WalletCurrency.RG), {} as never),
      ).rejects.toMatchObject({ response: { code: RG_NEGATIVE } });
    });

    it('RG short but not below zero keeps insufficient_rg', async () => {
      users.adjustWalletCurrency.mockResolvedValue(null);
      users.getWalletBalances.mockResolvedValue({ totalRc: 500, totalRg: 40 });
      await expect(
        wallet.debitInSession(debit(WalletCurrency.RG), {} as never),
      ).rejects.toMatchObject({ response: { code: 'insufficient_rg' } });
    });

    it('RC spends are not affected', async () => {
      users.adjustWalletCurrency.mockResolvedValue({
        balanceBefore: 500,
        balanceAfter: 400,
      });
      ledger.create.mockImplementation((r: Record<string, unknown>) =>
        Promise.resolve(row(r)),
      );
      const res = await wallet.applyDebit(debit(WalletCurrency.RC));
      expect(res.balanceAfter).toBe(400);
      expect(users.getWalletBalances).not.toHaveBeenCalled();
    });
  });

  describe('spend pre-checks', () => {
    it('insufficientBalanceError: RG below zero → RG_NEGATIVE, else insufficient_*', () => {
      expect(isRgNegativeError(insufficientBalanceError('RG', -5, 'x'))).toBe(
        true,
      );
      expect(
        insufficientBalanceError('RG', 10, 'x', { price: 50 }).getResponse(),
      ).toMatchObject({ code: 'insufficient_rg', price: 50 });
      expect(
        insufficientBalanceError('RC', -5, 'x').getResponse(),
      ).toMatchObject({ code: 'insufficient_rc' });
    });

    const pipeline = (totalRg: number) => {
      const walletMock = {
        debitInSession: jest.fn(),
        applyDebit: jest.fn(() =>
          Promise.resolve({ transactionId: 'tx', balanceAfter: 400 }),
        ),
        applyCredit: jest.fn(),
        afterGrantCommit: jest.fn(),
        getBalances: jest.fn(() =>
          Promise.resolve({ data: { totalRc: 500, totalRg } }),
        ),
      };
      const repo = {
        findOrder: jest.fn(() => Promise.resolve(null)),
        insertOrder: jest.fn((r: unknown) => Promise.resolve(r)),
        updateOrder: jest.fn((_id: unknown, p: Record<string, unknown>) =>
          Promise.resolve({ ...p }),
        ),
        deleteOrder: jest.fn(),
      };
      const svc = new StorePurchaseService(
        {} as never,
        repo as never,
        walletMock as never,
        {} as never,
        { bundlesEnabled: jest.fn(() => Promise.resolve(true)) } as never,
        {} as never,
        { emit: jest.fn() } as never,
        {
          findActiveByUserId: jest.fn(() => Promise.resolve([{ authType: 0 }])),
        } as never,
      );
      return { svc, walletMock, repo };
    };
    const draft = (o: Partial<SpendDraft>): SpendDraft => ({
      userId: USER,
      key: 'm18b-key-0001',
      sku: 'rename_card:1',
      kind: 'rename_card',
      itemCode: null,
      currency: 'RG',
      listPrice: 250,
      price: 250,
      deal: null,
      ...o,
    });

    it.each([
      [
        'Store item',
        { kind: 'item', sku: 'item:RIM-005', itemCode: 'RIM-005' },
      ],
      ['rental', { kind: 'rental', sku: 'rental:CAR-005:1d' }],
      ['Battle Pass', { kind: 'battle_pass', sku: 'battle_pass:BP1:premium' }],
      ['Plate', { kind: 'plate', sku: 'plate:SA-RUH-12345' }],
      ['Rename Cards', { kind: 'rename_card', sku: 'rename_card:1' }],
      ['Event Set', { kind: 'event_set', sku: 'event_set:e1:b1' }],
    ] as [string, Partial<SpendDraft>][])(
      'M17 spend: an RG %s is refused with RG_NEGATIVE, nothing written',
      async (_n, o) => {
        const { svc, walletMock, repo } = pipeline(-250);
        const apply = jest.fn();
        await expect(svc.spend(draft(o), apply)).rejects.toMatchObject({
          response: { code: RG_NEGATIVE, balance: -250 },
        });
        expect(repo.insertOrder).not.toHaveBeenCalled();
        expect(walletMock.applyDebit).not.toHaveBeenCalled();
        expect(apply).not.toHaveBeenCalled();
      },
    );

    it('M17 spend: an RC purchase goes on while RG is below zero', async () => {
      const { svc, walletMock } = pipeline(-250);
      const r = await svc.spend(
        draft({ currency: 'RC', sku: 'item:RIM-005', kind: 'item' }),
        jest.fn(() => Promise.resolve([])),
      );
      expect(r.created).toBe(true);
      expect(walletMock.applyDebit).toHaveBeenCalledWith(
        expect.objectContaining({ currency: 'RC', amount: 250 }),
      );
    });
  });
});
