import { Test, TestingModule } from '@nestjs/testing';
import { Types } from 'mongoose';
import { BadRequestException, ConflictException } from '@nestjs/common';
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

describe('WalletService', () => {
  let service: WalletService;
  let moduleRef: TestingModule;

  const mockUserService = {
    getWalletBalances: jest.fn(),
    adjustWalletCurrency: jest.fn(),
    syncCanonicalUserCache: jest.fn(),
  };

  const mockWalletTrxnRepo = {
    findByIdempotencyKey: jest.fn(),
    create: jest.fn(),
    findByUserId: jest.fn(),
    runInTransaction: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = (moduleRef = await Test.createTestingModule({
      providers: [
        WalletService,
        { provide: UserService, useValue: mockUserService },
        { provide: WalletTransactionRepository, useValue: mockWalletTrxnRepo },
        { provide: DailyCounterRepository, useValue: {} },
        { provide: ProsperityService, useValue: {} },
        ClockService,
        { provide: RemoteConfigService, useValue: {} },
        { provide: ServerAnalyticsService, useValue: { emit: jest.fn() } },
        { provide: AdminAuditService, useValue: { record: jest.fn() } },
      ],
    }).compile());

    service = module.get(WalletService);
  });

  it('returns wallet balances', async () => {
    mockUserService.getWalletBalances.mockResolvedValue({
      totalRc: 100,
      totalRg: 50,
      totalCoins: 1000,
      totalTickets: 2,
    });

    const result = await service.getBalances('user-1');

    expect(result.data).toEqual({
      totalRc: 100,
      totalRg: 50,
      totalCoins: 1000,
      totalTickets: 2,
    });
  });

  it('applyCredit records ledger after balance update', async () => {
    mockWalletTrxnRepo.findByIdempotencyKey.mockResolvedValue(null);
    mockUserService.adjustWalletCurrency.mockResolvedValue({
      balanceBefore: 0,
      balanceAfter: 500,
    });
    mockWalletTrxnRepo.create.mockResolvedValue({
      _id: 'tx-1',
      currency: WalletCurrency.RG,
      direction: WalletTrxnDirection.CREDIT,
      amount: 500,
      balanceBefore: 0,
      balanceAfter: 500,
    });

    const result = await service.applyCredit({
      userId: 'user-1',
      currency: WalletCurrency.RG,
      amount: 500,
      source: WalletSource.ADMIN,
    });

    expect(mockUserService.adjustWalletCurrency).toHaveBeenCalledWith(
      'user-1',
      'RG',
      500,
    );
    expect(result).toMatchObject({
      transactionId: 'tx-1',
      amount: 500,
      balanceAfter: 500,
      idempotentReplay: false,
    });
  });

  describe('with MONGO_TRANSACTIONS=true', () => {
    const session = { id: 'session-1' };

    beforeEach(() => {
      process.env.MONGO_TRANSACTIONS = 'true';
      mockWalletTrxnRepo.runInTransaction.mockImplementation(
        (fn: (s: unknown) => Promise<unknown>) => fn(session),
      );
    });

    afterEach(() => {
      delete process.env.MONGO_TRANSACTIONS;
    });

    it('applies balance and ledger with the same session, then syncs cache', async () => {
      mockWalletTrxnRepo.findByIdempotencyKey.mockResolvedValue(null);
      mockUserService.adjustWalletCurrency.mockResolvedValue({
        balanceBefore: 10,
        balanceAfter: 15,
      });
      mockWalletTrxnRepo.create.mockResolvedValue({
        _id: 'tx-2',
        currency: WalletCurrency.RC,
        direction: WalletTrxnDirection.CREDIT,
        amount: 5,
        balanceBefore: 10,
        balanceAfter: 15,
      });

      const result = await service.applyCredit({
        userId: 'user-1',
        currency: WalletCurrency.RC,
        amount: 5,
        source: WalletSource.ADMIN,
      });

      expect(mockUserService.adjustWalletCurrency).toHaveBeenCalledWith(
        'user-1',
        'RC',
        5,
        session,
      );
      expect(mockWalletTrxnRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 5 }),
        session,
      );
      expect(mockUserService.syncCanonicalUserCache).toHaveBeenCalledWith(
        'user-1',
      );
      expect(result.transactionId).toBe('tx-2');
      // Q11: one RC currency_earn after the commit, balance from the write.
      const analytics = moduleRef.get(ServerAnalyticsService);
      expect(analytics.emit).toHaveBeenCalledTimes(1);
      expect(analytics.emit).toHaveBeenCalledWith({
        name: 'currency_earn',
        userId: 'user-1',
        params: {
          currency: 'rc',
          source: 'other',
          amount: 5,
          balance_after: 15,
          mode: '',
          ref_id: '',
        },
      });
    });

    it('does not compensate manually when the ledger insert fails (transaction aborts)', async () => {
      mockWalletTrxnRepo.findByIdempotencyKey.mockResolvedValue(null);
      mockUserService.adjustWalletCurrency.mockResolvedValue({
        balanceBefore: 10,
        balanceAfter: 15,
      });
      mockWalletTrxnRepo.create.mockRejectedValue(new Error('write failed'));

      await expect(
        service.applyCredit({
          userId: 'user-1',
          currency: WalletCurrency.RC,
          amount: 5,
          source: WalletSource.ADMIN,
        }),
      ).rejects.toThrow('Wallet transaction could not be recorded!');
      expect(mockUserService.adjustWalletCurrency).toHaveBeenCalledTimes(1);
      expect(mockUserService.syncCanonicalUserCache).not.toHaveBeenCalled();
    });

    it('rejects insufficient balance inside the transaction', async () => {
      mockWalletTrxnRepo.findByIdempotencyKey.mockResolvedValue(null);
      mockUserService.adjustWalletCurrency.mockResolvedValue(null);

      await expect(
        service.applyDebit({
          userId: 'user-1',
          currency: WalletCurrency.RC,
          amount: 50,
          source: WalletSource.ADMIN,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  it('applyDebit rejects insufficient balance', async () => {
    mockWalletTrxnRepo.findByIdempotencyKey.mockResolvedValue(null);
    mockUserService.adjustWalletCurrency.mockResolvedValue(null);

    await expect(
      service.applyDebit({
        userId: 'user-1',
        currency: WalletCurrency.RG,
        amount: 1000,
        source: WalletSource.AUCTION,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('applyDebit records ledger on success', async () => {
    mockWalletTrxnRepo.findByIdempotencyKey.mockResolvedValue(null);
    mockUserService.adjustWalletCurrency.mockResolvedValue({
      balanceBefore: 5000,
      balanceAfter: 4000,
    });
    mockWalletTrxnRepo.create.mockResolvedValue({
      _id: 'tx-2',
      currency: WalletCurrency.RG,
      direction: WalletTrxnDirection.DEBIT,
      amount: 1000,
      balanceBefore: 5000,
      balanceAfter: 4000,
    });

    const result = await service.applyDebit({
      userId: 'user-1',
      currency: WalletCurrency.RG,
      amount: 1000,
      source: WalletSource.AUCTION,
      referenceType: 'plate_auction',
      referenceId: 'auction-1',
    });

    expect(mockUserService.adjustWalletCurrency).toHaveBeenCalledWith(
      'user-1',
      'RG',
      -1000,
    );
    expect(result.balanceAfter).toBe(4000);
  });

  it('returns existing transaction for duplicate idempotency key', async () => {
    mockWalletTrxnRepo.findByIdempotencyKey.mockResolvedValue({
      _id: 'tx-existing',
      userId: 'user-1',
      currency: WalletCurrency.RC,
      direction: WalletTrxnDirection.DEBIT,
      amount: 200,
      balanceBefore: 1000,
      balanceAfter: 800,
    });

    const result = await service.applyDebit({
      userId: 'user-1',
      currency: WalletCurrency.RC,
      amount: 200,
      source: WalletSource.STORE,
      idempotencyKey: 'store:1',
    });

    expect(mockUserService.adjustWalletCurrency).not.toHaveBeenCalled();
    expect(result.idempotentReplay).toBe(true);
    expect(result.transactionId).toBe('tx-existing');
  });

  it("rejects an idempotency key that belongs to another user's transaction", async () => {
    mockWalletTrxnRepo.findByIdempotencyKey.mockResolvedValue({
      _id: 'tx-other',
      userId: 'user-2',
      currency: WalletCurrency.RC,
      direction: WalletTrxnDirection.DEBIT,
      amount: 200,
      balanceBefore: 1000,
      balanceAfter: 800,
    });

    await expect(
      service.applyDebit({
        userId: 'user-1',
        currency: WalletCurrency.RC,
        amount: 200,
        source: WalletSource.STORE,
        idempotencyKey: 'store:1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(mockUserService.adjustWalletCurrency).not.toHaveBeenCalled();
  });

  it('rejects non-positive amounts', async () => {
    await expect(
      service.applyCredit({
        userId: 'user-1',
        currency: WalletCurrency.RC,
        amount: 0,
        source: WalletSource.ADMIN,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('DailyCounterRepository.deleteByUserId (account purge)', () => {
  it('deletes every counter of the player, all keys and days, by its ObjectId', async () => {
    const userId = new Types.ObjectId().toString();
    const model = {
      deleteMany: jest.fn().mockResolvedValue({ deletedCount: 2 }),
    };
    const repo = new DailyCounterRepository(model as never);

    await expect(repo.deleteByUserId(userId)).resolves.toEqual({
      deletedCount: 2,
    });
    expect(model.deleteMany).toHaveBeenCalledWith({
      userId: new Types.ObjectId(userId),
    });
  });
});
