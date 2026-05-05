import { Test, TestingModule } from '@nestjs/testing';
import { LevelProgressController } from './level-progress.controller';
import { LevelProgressService } from './level-progress.service';

describe('LevelProgressController', () => {
  let controller: LevelProgressController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [LevelProgressController],
      providers: [LevelProgressService],
    }).compile();

    controller = module.get<LevelProgressController>(LevelProgressController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
