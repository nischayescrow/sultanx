import { Test, TestingModule } from '@nestjs/testing';
import { MissionProgressController } from './mission-progress.controller';
import { MissionProgressService } from './mission-progress.service';

describe('MissionProgressController', () => {
  let controller: MissionProgressController;

  const mockService = {
    findByUserAndSeason: jest.fn(),
    findByUserId: jest.fn(),
    findAll: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    updateById: jest.fn(),
    replaceProgress: jest.fn(),
    upsertProgressItem: jest.fn(),
    deleteById: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MissionProgressController],
      providers: [{ provide: MissionProgressService, useValue: mockService }],
    }).compile();

    controller = module.get(MissionProgressController);
  });

  it('should be defined (APIs temporarily commented out)', () => {
    expect(controller).toBeDefined();
  });
});
