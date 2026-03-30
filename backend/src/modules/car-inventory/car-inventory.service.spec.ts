import { Test, TestingModule } from '@nestjs/testing';
import { CarInventoryService } from './car-inventory.service';

describe('CarInventoryService', () => {
  let service: CarInventoryService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [CarInventoryService],
    }).compile();

    service = module.get<CarInventoryService>(CarInventoryService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
