import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { LevelProgressService } from './level-progress.service';
import { LevelProgressRepository } from './repositories/level-progress.repository';
import { UserService } from '../user/user.service';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { QueueService } from '../queue/queue.service';
import { LevelProgress } from './schemas/level-progress.schema';

describe('LevelProgressService', () => {
  let service: LevelProgressService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LevelProgressService,
        { provide: LevelProgressRepository, useValue: { createMany: jest.fn() } },
        { provide: UserService, useValue: { findByIdFullDoc: jest.fn(), setLevelIfHigher: jest.fn() } },
        { provide: PlayerlevelService, useValue: { findPlayerLevelFromXp: jest.fn(), findByLevelNos: jest.fn(), getPlayerLevelInfo: jest.fn() } },
        { provide: GameDataService, useValue: { getGameAndAssetFullDocs: jest.fn() } },
        { provide: GameDataTrxnService, useValue: { createAuditOnlyMany: jest.fn(), grantInventoryCredits: jest.fn() } },
        { provide: QueueService, useValue: { addJob: jest.fn() } },
        { provide: getModelToken(LevelProgress.name), useValue: {} },
      ],
    }).compile();

    service = module.get<LevelProgressService>(LevelProgressService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
