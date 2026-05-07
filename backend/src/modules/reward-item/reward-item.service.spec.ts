import { Test, TestingModule } from '@nestjs/testing';
import { RewardItemService } from './reward-item.service';

describe('RewardItemService', () => {
  let service: RewardItemService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [RewardItemService],
    }).compile();

    service = module.get<RewardItemService>(RewardItemService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
