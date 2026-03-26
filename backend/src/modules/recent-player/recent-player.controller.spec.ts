import { Test, TestingModule } from '@nestjs/testing';
import { RecentPlayerController } from './recent-player.controller';
import { RecentPlayerService } from './recent-player.service';

describe('RecentPlayerController', () => {
  let controller: RecentPlayerController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RecentPlayerController],
      providers: [RecentPlayerService],
    }).compile();

    controller = module.get<RecentPlayerController>(RecentPlayerController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
