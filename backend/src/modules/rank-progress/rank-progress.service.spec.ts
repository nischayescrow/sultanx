import { Test, TestingModule } from '@nestjs/testing';
import { RankProgressService } from './rank-progress.service';
import { RankProgressRepository } from './repositories/rank-progress.repository';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';

describe('RankProgressService', () => {
  let service: RankProgressService;

  const mockRepo = {
    create: jest.fn(),
    createMany: jest.fn().mockResolvedValue(undefined),
    findById: jest.fn(),
    findByUserId: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    deleteByUserId: jest.fn(),
  };

  const mockTrxn = {
    findById: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RankProgressService,
        { provide: RankProgressRepository, useValue: mockRepo },
        { provide: GameDataTrxnService, useValue: mockTrxn },
      ],
    }).compile();

    service = module.get(RankProgressService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('createMany inserts without requiring existing game-data-trxn rows', async () => {
    const docs = [
      {
        userId: '507f1f77bcf86cd799439011',
        prevRank: 6,
        currentRank: 5,
        changedAt: new Date(),
        gameDataTrnxId: '507f1f77bcf86cd799439012',
      },
    ];
    await service.createMany(docs as any);
    expect(mockRepo.createMany).toHaveBeenCalledWith(docs);
    expect(mockTrxn.findById).not.toHaveBeenCalled();
  });
});
