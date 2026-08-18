import { Test, TestingModule } from '@nestjs/testing';
import { MatchHistoryService } from './match-history.service';
import { MatchHistoryRepository } from './repositories/match-history.repository';
import { GamemodeService } from '../gamemode/gamemode.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';

describe('MatchHistoryService', () => {
  let service: MatchHistoryService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MatchHistoryService,
        { provide: MatchHistoryRepository, useValue: {} },
        { provide: GamemodeService, useValue: {} },
        { provide: MatchPlayerDataService, useValue: {} },
        { provide: UserService, useValue: {} },
        { provide: RedisService, useValue: {} },
      ],
    }).compile();

    service = module.get<MatchHistoryService>(MatchHistoryService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
