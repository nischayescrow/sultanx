import { Test, TestingModule } from '@nestjs/testing';
import { RankProgressService } from './rank-progress.service';

describe('RankProgressService', () => {
  let service: RankProgressService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [RankProgressService],
    }).compile();

    service = module.get<RankProgressService>(RankProgressService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
