import { Test, TestingModule } from '@nestjs/testing';
import { RecentPlayerService } from './recent-player.service';

describe('RecentPlayerService', () => {
  let service: RecentPlayerService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [RecentPlayerService],
    }).compile();

    service = module.get<RecentPlayerService>(RecentPlayerService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
