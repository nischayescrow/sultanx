import { Test, TestingModule } from '@nestjs/testing';
import { LevelProgressService } from './level-progress.service';

describe('LevelProgressService', () => {
  let service: LevelProgressService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [LevelProgressService],
    }).compile();

    service = module.get<LevelProgressService>(LevelProgressService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
