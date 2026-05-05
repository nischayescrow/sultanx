import { Test, TestingModule } from '@nestjs/testing';
import { RankProgressController } from './rank-progress.controller';
import { RankProgressService } from './rank-progress.service';

describe('RankProgressController', () => {
  let controller: RankProgressController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RankProgressController],
      providers: [RankProgressService],
    }).compile();

    controller = module.get<RankProgressController>(RankProgressController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
