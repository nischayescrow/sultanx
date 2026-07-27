import { Test, TestingModule } from '@nestjs/testing';
import { MissionProgressTransactionController } from './mission-progress-transaction.controller';
import { MissionProgressTransactionService } from './mission-progress-transaction.service';

describe('MissionProgressTransactionController', () => {
  let controller: MissionProgressTransactionController;

  const mockService = {
    findByUserId: jest.fn(),
    findByUserSeasonMission: jest.fn(),
    findAll: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    completeMission: jest.fn(),
    claimReward: jest.fn(),
    updateById: jest.fn(),
    deleteById: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MissionProgressTransactionController],
      providers: [
        {
          provide: MissionProgressTransactionService,
          useValue: mockService,
        },
      ],
    }).compile();

    controller = module.get(MissionProgressTransactionController);
  });

  it('should be defined (APIs temporarily commented out)', () => {
    expect(controller).toBeDefined();
  });
});
