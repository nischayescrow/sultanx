import { Test, TestingModule } from '@nestjs/testing';
import { SeasonController } from './season.controller';
import { SeasonService } from './season.service';

describe('SeasonController', () => {
  let controller: SeasonController;

  const mockService = {
    findActive: jest.fn(),
    findAll: jest.fn(),
    findById: jest.fn(),
    findBySeasonId: jest.fn(),
    create: jest.fn(),
    updateById: jest.fn(),
    deleteById: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [SeasonController],
      providers: [{ provide: SeasonService, useValue: mockService }],
    }).compile();

    controller = module.get(SeasonController);
  });

  it('should be defined (APIs temporarily commented out)', () => {
    expect(controller).toBeDefined();
  });
});
