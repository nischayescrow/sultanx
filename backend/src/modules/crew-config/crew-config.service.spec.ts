import { CrewConfigService } from './crew-config.service';
import { CrewConfigStatus } from './schemas/crew-config.schema';

describe('CrewConfigService', () => {
  const configRepo = {
    findOne: jest.fn(),
    findActive: jest.fn(),
    create: jest.fn(),
  };
  const redisService = { get: jest.fn(), set: jest.fn() };

  const service = new CrewConfigService(
    configRepo as never,
    redisService as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    redisService.get.mockResolvedValue(null);
  });

  it('returns the active config for internal callers', async () => {
    configRepo.findActive.mockResolvedValue({
      _id: 'cfg-1',
      status: CrewConfigStatus.ACTIVE,
      maxMembers: 30,
      memberSeasonRankXpCap: 0,
      maxOfficers: 3,
      nameMinLength: 1,
      nameMaxLength: 20,
      tagMinLength: 3,
      tagMaxLength: 4,
      emblemIds: [1, 2],
    });

    const result = await service.getActive();

    expect(result?.id).toBe('cfg-1');
    expect(result?.maxMembers).toBe(30);
    expect(result?.memberSeasonRankXpCap).toBe(0);
  });

  it('treats a missing cap on an older config document as uncapped', async () => {
    configRepo.findActive.mockResolvedValue({
      _id: 'cfg-1',
      status: CrewConfigStatus.ACTIVE,
      maxMembers: 30,
      maxOfficers: 3,
      nameMinLength: 1,
      nameMaxLength: 20,
      tagMinLength: 3,
      tagMaxLength: 4,
      emblemIds: [1],
    });

    const result = await service.getActive();

    expect(result?.memberSeasonRankXpCap).toBe(0);
  });

  it('returns only the active emblem ids', async () => {
    configRepo.findActive.mockResolvedValue({
      _id: 'cfg-1',
      status: CrewConfigStatus.ACTIVE,
      maxMembers: 30,
      memberSeasonRankXpCap: 0,
      maxOfficers: 3,
      nameMinLength: 1,
      nameMaxLength: 20,
      tagMinLength: 3,
      tagMaxLength: 4,
      emblemIds: [1, 2, 3, 4, 5, 6, 7, 8],
    });

    await expect(service.getActiveEmblemIds()).resolves.toEqual({
      data: { emblemIds: [1, 2, 3, 4, 5, 6, 7, 8] },
    });
  });

  it('returns null when no active config exists', async () => {
    configRepo.findActive.mockResolvedValue(null);

    await expect(service.getActive()).resolves.toBeNull();
  });
});
