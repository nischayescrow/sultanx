import { NotImplementedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { SeasonRankResetService } from './season-rank-reset.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { buildLegacyRankConfigPayload as buildDefaultRankConfigPayload } from './testing/legacy-rank-config.fixture';

describe('SeasonRankResetService', () => {
  let service: SeasonRankResetService;

  const mockRankConfig = {
    getActive: jest.fn().mockResolvedValue(buildDefaultRankConfigPayload()),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SeasonRankResetService,
        { provide: RankConfigService, useValue: mockRankConfig },
      ],
    }).compile();
    service = module.get(SeasonRankResetService);
  });

  it('previewSoftResetLanding uses the PDF table', async () => {
    const landing = await service.previewSoftResetLanding(
      PlayerRankNo.SULTAN_X,
    );
    expect(landing.rank).toBe(PlayerRankNo.AMEER);
    expect(landing.subTier).toBe(RankSubTier.III);
    expect(landing.rankXp).toBe(300);
    expect(landing.placementRemaining).toBe(5);
  });

  it('softReset is not implemented in v1', async () => {
    await expect(service.softReset(1, 2)).rejects.toBeInstanceOf(
      NotImplementedException,
    );
  });
});
