import { Test, TestingModule } from '@nestjs/testing';
import { AchievementProgressService } from './achievement-progress.service';

describe('AchievementProgressService', () => {
  let service: AchievementProgressService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [AchievementProgressService],
    }).compile();

    service = module.get<AchievementProgressService>(AchievementProgressService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
