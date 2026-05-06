import { Test, TestingModule } from '@nestjs/testing';
import { AchievementProgressController } from './achievement-progress.controller';
import { AchievementProgressService } from './achievement-progress.service';

describe('AchievementProgressController', () => {
  let controller: AchievementProgressController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AchievementProgressController],
      providers: [AchievementProgressService],
    }).compile();

    controller = module.get<AchievementProgressController>(AchievementProgressController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
