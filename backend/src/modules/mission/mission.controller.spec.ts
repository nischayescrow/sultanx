import { Test, TestingModule } from '@nestjs/testing';
import { MissionController } from './mission.controller';
import { MissionService } from './mission.service';

describe('MissionController', () => {
  let controller: MissionController;

  const mockService = {
    findActive: jest.fn(),
    findBySeasonId: jest.fn(),
    findAll: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    updateById: jest.fn(),
    deleteById: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MissionController],
      providers: [{ provide: MissionService, useValue: mockService }],
    }).compile();

    controller = module.get(MissionController);
  });

  it('should be defined (APIs temporarily commented out)', () => {
    expect(controller).toBeDefined();
  });
});
