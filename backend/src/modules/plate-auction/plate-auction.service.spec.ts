import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { PlateAuctionService } from './plate-auction.service';
import { PlateAuctionRepository } from './repositories/plate-auction.repository';
import { PlateBidRepository } from './repositories/plate-bid.repository';
import { WalletService } from '../wallet/wallet.service';
import { PlateLeaseService } from '../plate-lease/plate-lease.service';
import { SeasonService } from '../season/season.service';
import { RedisService } from '../redis/redis.service';
import { AssetDataService } from '../assetData/assetData.service';
import { SocketService } from '../socket/socket.service';
import { NotifTriggerService } from '../notif/notif-trigger.service';
import { PlateAuctionStatus, PlateBidStatus } from './types/plate-auction.type';
import { PLATE_AUCTION_LOCK } from './constants/plate-auction.constants';
import {
  AssetType,
  PlateDistribution,
  PlateOwnershipModel,
} from '../assetData/schemas/assetData.schema';
import { assetRefKey } from '../assetData/assetData.service';

describe('PlateAuctionService', () => {
  let service: PlateAuctionService;

  const mockAuctionRepo = {
    findById: jest.fn(),
    findLive: jest.fn(),
    applyLeadingBid: jest.fn(),
    closeAuction: jest.fn(),
    findLiveToClose: jest.fn(),
    findScheduledToOpen: jest.fn(),
    markLive: jest.fn(),
    recordCloseFailure: jest.fn(),
    create: jest.fn(),
    cancelAuction: jest.fn(),
  };

  const mockBidRepo = {
    findByIdempotencyKey: jest.fn(),
    createPending: jest.fn(),
    markActive: jest.fn(),
    deletePending: jest.fn(),
    findById: jest.fn(),
    findUnresolvedByAuctionId: jest.fn(),
    markOutbid: jest.fn(),
    markWon: jest.fn(),
    markRefunded: jest.fn(),
  };

  const mockWallet = {
    applyDebit: jest.fn(),
    applyCredit: jest.fn(),
    findTransactionByIdempotencyKey: jest.fn(),
  };

  const mockLease = {
    grantLease: jest.fn(),
  };

  const mockSeason = {
    findBySeasonId: jest.fn(),
    requireActiveSeason: jest.fn(),
  };

  const mockRedis = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
    tryLock: jest.fn(),
    unlock: jest.fn(),
  };

  const mockAssetData = {
    fetchFullDocs: jest.fn(),
  };

  const mockNotif = {
    auctionOutbid: jest.fn().mockResolvedValue(undefined),
    auctionWon: jest.fn().mockResolvedValue(undefined),
    auctionRefund: jest.fn().mockResolvedValue(undefined),
  };

  const mockSocket = {
    emitPlateAuctionBidUpdated: jest.fn(),
    emitPlateAuctionTimerExtended: jest.fn(),
    emitPlateAuctionEnded: jest.fn(),
    emitPlateAuctionOpened: jest.fn(),
  };

  const liveAuction = {
    _id: 'auction-1',
    plateAssetId: 9001,
    seasonId: 1,
    status: PlateAuctionStatus.LIVE,
    startsAt: new Date('2020-01-01'),
    endsAt: new Date('2099-01-01'),
    reservePrice: 5000,
    minBid: 1000,
    bidIncrement: 100,
    currentHighestBid: 0,
    currentHighestBidderId: null,
    currentLeadingBidId: null,
    bidCount: 0,
    reserveMet: false,
    winnerUserId: null,
    finalPrice: null,
  };

  /** user-1 leads with bid-1 @ 1000. */
  const ledAuction = {
    ...liveAuction,
    currentHighestBid: 1000,
    currentHighestBidderId: 'user-1',
    currentLeadingBidId: 'bid-1',
  };

  const leaderBid = {
    _id: 'bid-1',
    userId: 'user-1',
    auctionId: 'auction-1',
    amount: 1000,
    status: PlateBidStatus.ACTIVE,
  };

  const endedAuction = {
    ...liveAuction,
    endsAt: new Date('2020-02-01'),
  };

  const pendingDoc = (id: string, userId: string, amount: number) => ({
    _id: id,
    userId,
    amount,
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    mockRedis.tryLock.mockResolvedValue(true);
    mockRedis.unlock.mockResolvedValue(true);
    mockWallet.applyCredit.mockImplementation(({ idempotencyKey }) =>
      Promise.resolve({ transactionId: `tx:${idempotencyKey}` }),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlateAuctionService,
        { provide: PlateAuctionRepository, useValue: mockAuctionRepo },
        { provide: PlateBidRepository, useValue: mockBidRepo },
        { provide: WalletService, useValue: mockWallet },
        { provide: PlateLeaseService, useValue: mockLease },
        { provide: SeasonService, useValue: mockSeason },
        { provide: RedisService, useValue: mockRedis },
        { provide: AssetDataService, useValue: mockAssetData },
        { provide: SocketService, useValue: mockSocket },
        { provide: NotifTriggerService, useValue: mockNotif },
      ],
    }).compile();

    service = module.get(PlateAuctionService);
  });

  describe('placeBid', () => {
    it('places first bid: reserve → debit → active → leader (with CAS on no leader)', async () => {
      mockAuctionRepo.findById.mockResolvedValue({ ...liveAuction });
      mockBidRepo.createPending.mockResolvedValue(
        pendingDoc('bid-1', 'user-1', 1000),
      );
      mockWallet.applyDebit.mockResolvedValue({ transactionId: 'tx-debit-1' });
      mockAuctionRepo.applyLeadingBid.mockResolvedValue({
        ...liveAuction,
        currentHighestBid: 1000,
      });

      const result = await service.placeBid('user-1', 'auction-1', {
        amount: 1000,
      });

      expect(mockWallet.applyDebit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          amount: 1000,
          idempotencyKey: 'plate-auction:debit:bid-1',
        }),
      );
      expect(mockBidRepo.markActive).toHaveBeenCalledWith(
        'bid-1',
        'tx-debit-1',
      );
      expect(mockAuctionRepo.applyLeadingBid).toHaveBeenCalledWith(
        'auction-1',
        expect.objectContaining({
          amount: 1000,
          leadingBidId: 'bid-1',
          expectedLeadingBidId: null,
        }),
      );
      expect(result.data.amount).toBe(1000);
      expect(result.data.currentHighestBid).toBe(1000);
      expect(mockSocket.emitPlateAuctionBidUpdated).toHaveBeenCalled();
      expect(mockRedis.unlock).toHaveBeenCalled();
    });

    it('rejects bid below minimum without reserving or debiting', async () => {
      mockAuctionRepo.findById.mockResolvedValue({ ...liveAuction });

      await expect(
        service.placeBid('user-1', 'auction-1', { amount: 500 }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(mockBidRepo.createPending).not.toHaveBeenCalled();
      expect(mockWallet.applyDebit).not.toHaveBeenCalled();
    });

    it('outbid: debits the new bidder before refunding the previous leader', async () => {
      mockAuctionRepo.findById.mockResolvedValue({ ...ledAuction });
      mockBidRepo.findById.mockResolvedValue({ ...leaderBid });
      mockBidRepo.createPending.mockResolvedValue(
        pendingDoc('bid-2', 'user-2', 1100),
      );
      mockWallet.applyDebit.mockResolvedValue({ transactionId: 'tx-debit-2' });
      mockAuctionRepo.applyLeadingBid.mockResolvedValue({
        ...ledAuction,
        currentHighestBid: 1100,
      });

      await service.placeBid('user-2', 'auction-1', { amount: 1100 });

      expect(mockAuctionRepo.applyLeadingBid).toHaveBeenCalledWith(
        'auction-1',
        expect.objectContaining({ expectedLeadingBidId: 'bid-1' }),
      );
      expect(mockWallet.applyCredit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          amount: 1000,
          idempotencyKey: 'plate-auction:refund:bid-1',
        }),
      );
      expect(mockBidRepo.markOutbid).toHaveBeenCalledWith(
        'bid-1',
        'tx:plate-auction:refund:bid-1',
      );

      const debitOrder = mockWallet.applyDebit.mock.invocationCallOrder[0];
      const leaderOrder =
        mockAuctionRepo.applyLeadingBid.mock.invocationCallOrder[0];
      const refundOrder = mockWallet.applyCredit.mock.invocationCallOrder[0];
      expect(debitOrder).toBeLessThan(leaderOrder);
      expect(leaderOrder).toBeLessThan(refundOrder);
      // M07: NT-017 to the passed leader, with the refund's Inbox receipt.
      expect(mockNotif.auctionOutbid).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          refundedBidId: 'bid-1',
          newBidId: 'bid-2',
          plateAssetId: 9001,
          currentBid: 1100,
        }),
      );
    });

    it('failed debit leaves the previous leader untouched (no free plate)', async () => {
      mockAuctionRepo.findById.mockResolvedValue({ ...ledAuction });
      mockBidRepo.findById.mockResolvedValue({ ...leaderBid });
      mockBidRepo.createPending.mockResolvedValue(
        pendingDoc('bid-2', 'user-2', 1100),
      );
      mockWallet.applyDebit.mockRejectedValue(
        new BadRequestException('Insufficient RG balance!'),
      );

      await expect(
        service.placeBid('user-2', 'auction-1', { amount: 1100 }),
      ).rejects.toThrow('Insufficient RG balance!');

      expect(mockBidRepo.deletePending).toHaveBeenCalledWith('bid-2');
      expect(mockWallet.applyCredit).not.toHaveBeenCalled();
      expect(mockBidRepo.markOutbid).not.toHaveBeenCalled();
      expect(mockAuctionRepo.applyLeadingBid).not.toHaveBeenCalled();
      expect(mockRedis.unlock).toHaveBeenCalled();
    });

    it('lost compare-and-swap refunds the new bidder only', async () => {
      mockAuctionRepo.findById.mockResolvedValue({ ...ledAuction });
      mockBidRepo.findById.mockResolvedValue({ ...leaderBid });
      mockBidRepo.createPending.mockResolvedValue(
        pendingDoc('bid-2', 'user-2', 1100),
      );
      mockWallet.applyDebit.mockResolvedValue({ transactionId: 'tx-debit-2' });
      mockAuctionRepo.applyLeadingBid.mockResolvedValue(null);

      await expect(
        service.placeBid('user-2', 'auction-1', { amount: 1100 }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(mockWallet.applyCredit).toHaveBeenCalledTimes(1);
      expect(mockWallet.applyCredit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-2',
          amount: 1100,
          idempotencyKey: 'plate-auction:refund:bid-2',
        }),
      );
      expect(mockBidRepo.markRefunded).toHaveBeenCalledWith(
        'bid-2',
        'tx:plate-auction:refund:bid-2',
      );
      expect(mockBidRepo.markOutbid).not.toHaveBeenCalled();
    });

    it('self-raise escrows the new amount, then refunds the old own bid', async () => {
      mockAuctionRepo.findById.mockResolvedValue({ ...ledAuction });
      mockBidRepo.findById.mockResolvedValue({ ...leaderBid });
      mockBidRepo.createPending.mockResolvedValue(
        pendingDoc('bid-2', 'user-1', 1500),
      );
      mockWallet.applyDebit.mockResolvedValue({ transactionId: 'tx-debit-2' });
      mockAuctionRepo.applyLeadingBid.mockResolvedValue({
        ...ledAuction,
        currentHighestBid: 1500,
      });

      await service.placeBid('user-1', 'auction-1', { amount: 1500 });

      expect(mockWallet.applyDebit).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', amount: 1500 }),
      );
      expect(mockWallet.applyCredit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          amount: 1000,
          meta: expect.objectContaining({ reason: 'self_raise' }),
        }),
      );
      expect(mockNotif.auctionOutbid).not.toHaveBeenCalled();
    });

    it('replays an existing bid for the same key without a debit', async () => {
      mockBidRepo.findByIdempotencyKey.mockResolvedValue({
        ...leaderBid,
        walletDebitTransactionId: 'tx-debit-1',
      });
      mockAuctionRepo.findById.mockResolvedValue({ ...ledAuction });

      const result = await service.placeBid('user-1', 'auction-1', {
        amount: 1000,
        idempotencyKey: 'k1',
      });

      expect(result.data.bidId).toBe('bid-1');
      expect(result.data.walletTransactionId).toBe('tx-debit-1');
      expect(mockWallet.applyDebit).not.toHaveBeenCalled();
      expect(mockRedis.tryLock).not.toHaveBeenCalled();
    });

    it('double submit racing past the key check gets a replay, never a refund', async () => {
      mockBidRepo.findByIdempotencyKey
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          ...leaderBid,
          walletDebitTransactionId: 'tx-debit-1',
        });
      mockAuctionRepo.findById.mockResolvedValue({ ...liveAuction });
      mockBidRepo.createPending.mockRejectedValue({ code: 11000 });

      const result = await service.placeBid('user-1', 'auction-1', {
        amount: 1000,
        idempotencyKey: 'k1',
      });

      expect(result.data.bidId).toBe('bid-1');
      expect(mockWallet.applyDebit).not.toHaveBeenCalled();
      expect(mockWallet.applyCredit).not.toHaveBeenCalled();
    });

    it('duplicate that waited on the lock replays instead of failing validation', async () => {
      // First lookup (before the lock) misses; the first request then wins,
      // so inside the lock the auction is already led by that same bid.
      mockBidRepo.findByIdempotencyKey
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          ...leaderBid,
          amount: 2500,
          walletDebitTransactionId: 'tx-debit-1',
        });
      mockAuctionRepo.findById.mockResolvedValue({
        ...ledAuction,
        currentHighestBid: 2500,
      });

      const result = await service.placeBid('user-1', 'auction-1', {
        amount: 2500,
        idempotencyKey: 'k1',
      });

      expect(result.data.bidId).toBe('bid-1');
      expect(mockBidRepo.createPending).not.toHaveBeenCalled();
      expect(mockWallet.applyDebit).not.toHaveBeenCalled();
    });

    it('returns 409 while the same key is still pending', async () => {
      mockBidRepo.findByIdempotencyKey.mockResolvedValue({
        ...leaderBid,
        status: PlateBidStatus.PENDING,
      });

      await expect(
        service.placeBid('user-1', 'auction-1', {
          amount: 1000,
          idempotencyKey: 'k1',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it("rejects reusing another user's idempotency key", async () => {
      mockBidRepo.findByIdempotencyKey.mockResolvedValue({ ...leaderBid });

      await expect(
        service.placeBid('user-2', 'auction-1', {
          amount: 1100,
          idempotencyKey: 'k1',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('returns 409 when the auction lock stays busy', async () => {
      const original = PLATE_AUCTION_LOCK.bidWaitMs;
      PLATE_AUCTION_LOCK.bidWaitMs = 0;
      mockRedis.tryLock.mockResolvedValue(false);

      try {
        await expect(
          service.placeBid('user-1', 'auction-1', { amount: 1000 }),
        ).rejects.toBeInstanceOf(ConflictException);
      } finally {
        PLATE_AUCTION_LOCK.bidWaitMs = original;
      }

      expect(mockAuctionRepo.findById).not.toHaveBeenCalled();
    });
  });

  describe('closeSingleAuction', () => {
    beforeEach(() => {
      mockSeason.findBySeasonId.mockResolvedValue({
        data: { seasonId: 1, endDate: new Date('2099-12-31') },
      });
      mockAuctionRepo.closeAuction.mockResolvedValue({});
    });

    it('reserve met: grants lease, marks won, sweeps other escrow, closes', async () => {
      mockAuctionRepo.findById.mockResolvedValue({
        ...endedAuction,
        currentHighestBid: 6000,
        currentHighestBidderId: 'user-1',
        currentLeadingBidId: 'bid-1',
      });
      mockBidRepo.findById.mockResolvedValue({ ...leaderBid, amount: 6000 });
      mockBidRepo.findUnresolvedByAuctionId.mockResolvedValue([
        { ...leaderBid, amount: 6000 },
        {
          _id: 'bid-orphan',
          userId: 'user-2',
          amount: 5500,
          status: PlateBidStatus.ACTIVE,
        },
        {
          _id: 'bid-pending',
          userId: 'user-3',
          amount: 5600,
          status: PlateBidStatus.PENDING,
        },
      ]);
      mockWallet.findTransactionByIdempotencyKey.mockResolvedValue(null);

      await expect(service.closeSingleAuction('auction-1')).resolves.toBe(true);

      expect(mockLease.grantLease).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', plateAssetId: 9001 }),
      );
      expect(mockBidRepo.markWon).toHaveBeenCalledWith('bid-1');
      expect(mockWallet.applyCredit).toHaveBeenCalledTimes(1);
      expect(mockWallet.applyCredit).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-2', amount: 5500 }),
      );
      expect(mockBidRepo.deletePending).toHaveBeenCalledWith('bid-pending');
      // M07: NT-018 Won to the winner, NT-018 Refund to the swept bid.
      expect(mockNotif.auctionWon).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', finalBid: 6000 }),
      );
      expect(mockNotif.auctionRefund).toHaveBeenCalledTimes(1);
      expect(mockNotif.auctionRefund).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-2',
          bidId: 'bid-orphan',
          refundRg: 5500,
          cancelled: false,
        }),
      );
      expect(mockAuctionRepo.closeAuction).toHaveBeenCalledWith(
        'auction-1',
        expect.objectContaining({ reserveMet: true, winnerUserId: 'user-1' }),
      );
      expect(mockSocket.emitPlateAuctionEnded).toHaveBeenCalled();
    });

    it('reserve not met: refunds the leader and closes without a winner', async () => {
      mockAuctionRepo.findById.mockResolvedValue({
        ...endedAuction,
        currentHighestBid: 1000,
        currentHighestBidderId: 'user-1',
        currentLeadingBidId: 'bid-1',
      });
      mockBidRepo.findUnresolvedByAuctionId.mockResolvedValue([
        { ...leaderBid },
      ]);

      await service.closeSingleAuction('auction-1');

      expect(mockLease.grantLease).not.toHaveBeenCalled();
      expect(mockWallet.applyCredit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          amount: 1000,
          meta: expect.objectContaining({ reason: 'reserve_not_met' }),
        }),
      );
      expect(mockBidRepo.markRefunded).toHaveBeenCalledWith(
        'bid-1',
        'tx:plate-auction:refund:bid-1',
      );
      expect(mockAuctionRepo.closeAuction).toHaveBeenCalledWith(
        'auction-1',
        expect.objectContaining({ reserveMet: false, winnerUserId: null }),
      );
    });

    it('refunds a pending bid whose debit was recorded', async () => {
      mockAuctionRepo.findById.mockResolvedValue({ ...endedAuction });
      mockBidRepo.findUnresolvedByAuctionId.mockResolvedValue([
        {
          _id: 'bid-pending',
          userId: 'user-3',
          amount: 1200,
          status: PlateBidStatus.PENDING,
        },
      ]);
      mockWallet.findTransactionByIdempotencyKey.mockResolvedValue({
        transactionId: 'tx-debit-p',
      });

      await service.closeSingleAuction('auction-1');

      expect(mockWallet.applyCredit).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-3', amount: 1200 }),
      );
      expect(mockBidRepo.deletePending).not.toHaveBeenCalled();
    });

    it('skips when another instance holds the auction lock', async () => {
      mockRedis.tryLock.mockResolvedValue(false);

      await expect(service.closeSingleAuction('auction-1')).resolves.toBe(
        false,
      );
      expect(mockAuctionRepo.findById).not.toHaveBeenCalled();
    });

    it('does not close when anti-snipe moved endsAt into the future', async () => {
      mockAuctionRepo.findById.mockResolvedValue({ ...liveAuction });

      await expect(service.closeSingleAuction('auction-1')).resolves.toBe(
        false,
      );
      expect(mockAuctionRepo.closeAuction).not.toHaveBeenCalled();
    });
  });

  describe('admin close / cancel (ADM-14, ledger refunds in the game)', () => {
    beforeEach(() => {
      mockSeason.findBySeasonId.mockResolvedValue({
        data: { seasonId: 1, endDate: new Date('2099-12-31') },
      });
      mockAuctionRepo.closeAuction.mockResolvedValue({});
    });

    it('admin close ends a live auction early: lease to the leader, others refunded', async () => {
      const early = {
        ...liveAuction,
        currentHighestBid: 6000,
        currentHighestBidderId: 'user-1',
        currentLeadingBidId: 'bid-1',
      };
      mockAuctionRepo.findById.mockResolvedValue(early);
      mockBidRepo.findById.mockResolvedValue({ ...leaderBid, amount: 6000 });
      mockBidRepo.findUnresolvedByAuctionId.mockResolvedValue([
        { ...leaderBid, amount: 6000 },
        {
          _id: 'bid-2',
          userId: 'user-2',
          amount: 5500,
          status: PlateBidStatus.ACTIVE,
        },
      ]);

      await service.adminClose('auction-1');

      expect(mockLease.grantLease).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1' }),
      );
      expect(mockWallet.applyCredit).toHaveBeenCalledTimes(1);
      expect(mockWallet.applyCredit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-2',
          amount: 5500,
          idempotencyKey: 'plate-auction:refund:bid-2',
        }),
      );
      expect(mockAuctionRepo.closeAuction).toHaveBeenCalled();
    });

    it('admin close refuses an auction that is not live', async () => {
      mockAuctionRepo.findById.mockResolvedValue({
        ...liveAuction,
        status: PlateAuctionStatus.CLOSED,
      });
      await expect(service.adminClose('auction-1')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(mockAuctionRepo.closeAuction).not.toHaveBeenCalled();
    });

    it('admin cancel refunds every escrowed bid and grants no lease', async () => {
      mockAuctionRepo.findById.mockResolvedValue({ ...ledAuction });
      mockBidRepo.findUnresolvedByAuctionId.mockResolvedValue([
        { ...leaderBid },
      ]);
      mockAuctionRepo.cancelAuction.mockResolvedValue({
        ...ledAuction,
        status: PlateAuctionStatus.CANCELLED,
      });

      const res = await service.adminCancel('auction-1');

      expect(res.status).toBe(PlateAuctionStatus.CANCELLED);
      expect(mockLease.grantLease).not.toHaveBeenCalled();
      expect(mockWallet.applyCredit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          amount: 1000,
          meta: expect.objectContaining({ reason: 'cancelled' }),
        }),
      );
      expect(mockBidRepo.markRefunded).toHaveBeenCalledWith(
        'bid-1',
        'tx:plate-auction:refund:bid-1',
      );
      expect(mockSocket.emitPlateAuctionEnded).toHaveBeenCalledWith(
        expect.objectContaining({ closeReason: 'cancelled' }),
      );
      expect(mockNotif.auctionRefund).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1', cancelled: true }),
      );
    });

    it('admin cancel returns 409 while the auction lock stays busy', async () => {
      mockRedis.tryLock.mockResolvedValue(false);
      await expect(service.adminCancel('auction-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(mockWallet.applyCredit).not.toHaveBeenCalled();
    });
  });

  describe('closeDueAuctions', () => {
    it('isolates a failing auction and keeps closing the rest', async () => {
      mockAuctionRepo.findLiveToClose.mockResolvedValue([
        { _id: 'auction-bad' },
        { _id: 'auction-good' },
      ]);
      mockAuctionRepo.findById.mockImplementation((id: string) =>
        Promise.resolve({
          ...endedAuction,
          _id: id,
          currentHighestBid: 6000,
          currentHighestBidderId: 'user-1',
          currentLeadingBidId: 'bid-1',
        }),
      );
      mockBidRepo.findById.mockResolvedValue({ ...leaderBid, amount: 6000 });
      mockBidRepo.findUnresolvedByAuctionId.mockResolvedValue([]);
      mockSeason.findBySeasonId.mockResolvedValue({
        data: { seasonId: 1, endDate: new Date('2099-12-31') },
      });
      mockLease.grantLease
        .mockRejectedValueOnce(new Error('inventory missing'))
        .mockResolvedValueOnce({ status: true });
      mockAuctionRepo.closeAuction.mockResolvedValue({});
      mockAuctionRepo.recordCloseFailure.mockResolvedValue({
        closeAttempts: 1,
      });

      await expect(service.closeDueAuctions()).resolves.toBe(1);

      expect(mockAuctionRepo.recordCloseFailure).toHaveBeenCalledWith(
        'auction-bad',
        'inventory missing',
      );
      expect(mockAuctionRepo.closeAuction).toHaveBeenCalledTimes(1);
      expect(mockAuctionRepo.closeAuction).toHaveBeenCalledWith(
        'auction-good',
        expect.anything(),
      );
    });
  });

  describe('lifecycle', () => {
    it('openScheduledAuctions flips due lots live and emits opened', async () => {
      mockAuctionRepo.findScheduledToOpen.mockResolvedValue([
        { _id: 'auction-s1' },
        { _id: 'auction-s2' },
      ]);
      mockAuctionRepo.markLive
        .mockResolvedValueOnce({ ...liveAuction, _id: 'auction-s1' })
        .mockResolvedValueOnce(null);

      await expect(service.openScheduledAuctions()).resolves.toBe(1);
      expect(mockSocket.emitPlateAuctionOpened).toHaveBeenCalledTimes(1);
    });

    it('findActive lists only live auctions', async () => {
      mockRedis.get.mockResolvedValue(null);
      mockAuctionRepo.findLive.mockResolvedValue([{ ...liveAuction }]);

      const result = await service.findActive();

      expect(mockAuctionRepo.findLive).toHaveBeenCalled();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].status).toBe(PlateAuctionStatus.LIVE);
    });
  });

  it('creates auction for auction-eligible plate', async () => {
    mockAssetData.fetchFullDocs.mockResolvedValue(
      new Map([
        [
          assetRefKey(AssetType.NUMBER_PLATE_NUMBER, 9001),
          {
            metaData: {
              plateDistribution: PlateDistribution.AUCTION,
              plateOwnershipModel: PlateOwnershipModel.SEASONAL_LEASE,
            },
          },
        ],
      ]),
    );
    mockSeason.requireActiveSeason.mockResolvedValue({
      seasonId: 1,
      endDate: new Date('2099-12-31'),
    });
    mockAuctionRepo.create.mockResolvedValue({
      ...liveAuction,
      _id: 'auction-new',
    });

    const result = await service.createAuction({ plateAssetId: 9001 });

    expect(result.data.plateAssetId).toBe(9001);
    expect(mockAuctionRepo.create).toHaveBeenCalled();
  });
});
