import { Test, TestingModule } from '@nestjs/testing';
import { CarInventoryController } from './car-inventory.controller';
import { CarInventoryService } from './car-inventory.service';

describe('CarInventoryController', () => {
  let controller: CarInventoryController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CarInventoryController],
      providers: [CarInventoryService],
    }).compile();

    controller = module.get<CarInventoryController>(CarInventoryController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
