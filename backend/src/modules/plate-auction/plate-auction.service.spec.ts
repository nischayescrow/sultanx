import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PlateAuctionService } from './plate-auction.service';
import { PlateAuctionRepository } from './repositories/plate-auction.repository';
import { PlateBidRepository } from './repositories/plate-bid.repository';
import { WalletService } from '../wallet/wallet.service';
import { PlateLeaseService } from '../plate-lease/plate-lease.service';
import { SeasonService } from '../season/season.service';
import { RedisService } from '../redis/redis.service';
import { AssetDataService } from '../assetData/assetData.service';
import { SocketService } from '../socket/socket.service';
import {
  PlateAuctionStatus,
  PlateBidStatus,
} from './types/plate-auction.type';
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
    applyLeadingBid: jest.fn(),
    closeAuction: jest.fn(),
    findLiveToClose: jest.fn(),
    create: jest.fn(),
  };

  const mockBidRepo = {
    findByIdempotencyKey: jest.fn(),
    create: jest.fn(),
    findById: jest.fn(),
    markOutbid: jest.fn(),
    markWon: jest.fn(),
    markRefunded: jest.fn(),
  };

  const mockWallet = {
    applyDebit: jest.fn(),
    applyCredit: jest.fn(),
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
  };

  const mockAssetData = {
    fetchFullDocs: jest.fn(),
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

  beforeEach(async () => {
    jest.clearAllMocks();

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
      ],
    }).compile();

    service = module.get(PlateAuctionService);
  });

  it('places first bid with RG escrow debit', async () => {
    mockAuctionRepo.findById.mockResolvedValue({ ...liveAuction });
    mockWallet.applyDebit.mockResolvedValue({
      transactionId: 'tx-debit-1',
    });
    mockBidRepo.create.mockResolvedValue({
      _id: 'bid-1',
      amount: 1000,
    });
    mockAuctionRepo.applyLeadingBid.mockResolvedValue({
      ...liveAuction,
      currentHighestBid: 1000,
    });

    const result = await service.placeBid('user-1', 'auction-1', {
      amount: 1000,
    });

    expect(mockWallet.applyDebit).toHaveBeenCalled();
    expect(result.data.amount).toBe(1000);
    expect(result.data.currentHighestBid).toBe(1000);
    expect(mockSocket.emitPlateAuctionBidUpdated).toHaveBeenCalled();
  });

  it('rejects bid below minimum', async () => {
    mockAuctionRepo.findById.mockResolvedValue({ ...liveAuction });

    await expect(
      service.placeBid('user-1', 'auction-1', { amount: 500 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refunds previous leader when outbid', async () => {
    mockAuctionRepo.findById.mockResolvedValue({
      ...liveAuction,
      currentHighestBid: 1000,
      currentHighestBidderId: 'user-1',
      currentLeadingBidId: 'bid-1',
    });
    mockBidRepo.findById.mockResolvedValue({
      _id: 'bid-1',
      userId: 'user-1',
      amount: 1000,
      status: PlateBidStatus.ACTIVE,
    });
    mockWallet.applyCredit.mockResolvedValue({ transactionId: 'tx-refund-1' });
    mockWallet.applyDebit.mockResolvedValue({ transactionId: 'tx-debit-2' });
    mockBidRepo.create.mockResolvedValue({ _id: 'bid-2', amount: 1100 });
    mockAuctionRepo.applyLeadingBid.mockResolvedValue({
      ...liveAuction,
      currentHighestBid: 1100,
    });

    await service.placeBid('user-2', 'auction-1', { amount: 1100 });

    expect(mockWallet.applyCredit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        amount: 1000,
      }),
    );
    expect(mockBidRepo.markOutbid).toHaveBeenCalledWith(
      'bid-1',
      'tx-refund-1',
    );
  });

  it('closes auction with lease when reserve met', async () => {
    mockAuctionRepo.findById.mockResolvedValue({
      ...liveAuction,
      currentHighestBid: 6000,
      currentHighestBidderId: 'user-1',
      currentLeadingBidId: 'bid-1',
    });
    mockSeason.findBySeasonId.mockResolvedValue({
      data: { seasonId: 1, endDate: new Date('2099-12-31') },
    });
    mockAuctionRepo.closeAuction.mockResolvedValue({});

    await service.closeSingleAuction('auction-1');

    expect(mockBidRepo.markWon).toHaveBeenCalledWith('bid-1');
    expect(mockLease.grantLease).toHaveBeenCalled();
    expect(mockAuctionRepo.closeAuction).toHaveBeenCalled();
    expect(mockSocket.emitPlateAuctionEnded).toHaveBeenCalled();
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
    mockSeason.requireActiveSeason = jest.fn().mockResolvedValue({
      seasonId: 1,
      endDate: new Date('2099-12-31'),
    });
    mockAuctionRepo.create = jest.fn().mockResolvedValue({
      ...liveAuction,
      _id: 'auction-new',
    });

    const result = await service.createAuction({ plateAssetId: 9001 });

    expect(result.data.plateAssetId).toBe(9001);
    expect(mockAuctionRepo.create).toHaveBeenCalled();
  });
});
