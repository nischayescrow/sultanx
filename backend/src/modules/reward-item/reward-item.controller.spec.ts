import { Test, TestingModule } from '@nestjs/testing';
import { RewardItemController } from './reward-item.controller';
import { RewardItemService } from './reward-item.service';

describe('RewardItemController', () => {
  let controller: RewardItemController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RewardItemController],
      providers: [RewardItemService],
    }).compile();

    controller = module.get<RewardItemController>(RewardItemController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
