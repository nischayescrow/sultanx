import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { LevelProgressService } from './level-progress.service';
import { LevelProgressRepository } from './repositories/level-progress.repository';
import { UserService } from '../user/user.service';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { QueueService } from '../queue/queue.service';
import { LevelRewardService } from '../reward-grant/level-reward.service';
import { RewardGrantItemStatus } from '../reward-grant/schemas/reward-grant.schema';
import { levelForXp, levelTargetFor } from '../playerlevel/level-curve';
import { LevelProgress } from './schemas/level-progress.schema';

const USER = new Types.ObjectId();

describe('LevelProgressService (M08 level-ups)', () => {
  let service: LevelProgressService;
  let repo: { createMany: jest.Mock; paidLevels: jest.Mock };
  let users: { setLevelIfHigher: jest.Mock };
  let levelRewards: { grantLevel: jest.Mock };

  beforeEach(async () => {
    repo = {
      createMany: jest.fn(),
      paidLevels: jest.fn(async () => new Set<number>()),
    };
    users = {
      setLevelIfHigher: jest.fn(async (_id, level, levelTarget) => ({
        _id: USER,
        level,
        levelTarget,
        isMaxLevel: level >= 50,
      })),
    };
    levelRewards = {
      grantLevel: jest.fn(async (_userId: string, level: number) => ({
        grantId: new Types.ObjectId().toHexString(),
        created: true,
        level,
        rc: { base: 50, granted: 50, transactionId: 't' },
        item: {
          itemCode: level === 12 ? 'RNC-001' : `X-TBD-L${level}`,
          status:
            level === 12
              ? RewardGrantItemStatus.GRANTED
              : RewardGrantItemStatus.PENDING_CATALOG,
          assetType: null,
          assetId: null,
        },
      })),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LevelProgressService,
        { provide: LevelProgressRepository, useValue: repo },
        { provide: UserService, useValue: { findByIdFullDoc: jest.fn(), ...users } },
        {
          provide: PlayerlevelService,
          useValue: {
            findPlayerLevelFromXp: (xp: number) => ({
              level: levelForXp(xp),
              levelTarget: levelTargetFor(levelForXp(xp)),
            }),
          },
        },
        { provide: GameDataService, useValue: {} },
        { provide: GameDataTrxnService, useValue: { findById: jest.fn() } },
        { provide: QueueService, useValue: { addJob: jest.fn() } },
        { provide: LevelRewardService, useValue: levelRewards },
        { provide: getModelToken(LevelProgress.name), useValue: {} },
      ],
    }).compile();

    service = module.get<LevelProgressService>(LevelProgressService);
  });

  it('L49 + 4,900 LXP → L50: grants L50, claims level 50 / target 122,500, popup says max level', async () => {
    const out = await service.applyLevelUpsFromUser({
      _id: USER,
      level: 49,
      totalXp: 122_500,
      levelTarget: 122_500,
    });

    expect(levelRewards.grantLevel).toHaveBeenCalledTimes(1);
    expect(levelRewards.grantLevel).toHaveBeenCalledWith(String(USER), 50, {
      lxpTotal: 122_500,
    });
    expect(users.setLevelIfHigher).toHaveBeenCalledWith(String(USER), 50, 122_500);
    expect(out?.levelPopUp).toMatchObject({
      current_level: 50,
      rc: 50,
      item_code: 'X-TBD-L50',
      is_max_level: true,
    });
    expect(repo.createMany).toHaveBeenCalledWith([
      expect.objectContaining({ prevLevel: 49, currentLevel: 50, rcGranted: 50, gameDataTrnxId: null }),
    ]);
  });

  it('several levels at once pay each level in order (L11 → L13, Rename Card at L12)', async () => {
    await service.applyLevelUpsFromUser({ _id: USER, level: 11, totalXp: 7800, levelTarget: 6600 });
    expect(levelRewards.grantLevel.mock.calls.map((c) => c[1])).toEqual([12, 13]);
    const rows = repo.createMany.mock.calls[0][0];
    expect(rows[0]).toMatchObject({ currentLevel: 12, itemCode: 'RNC-001' });
    expect(rows[0].gameDataTrnxId).toBe(rows[0].rewardGrantId);
  });

  it('no level-up below the next level or at the cap', async () => {
    expect(
      await service.applyLevelUpsFromUser({ _id: USER, level: 50, totalXp: 122_500, levelTarget: 122_500 }),
    ).toBeUndefined();
    expect(
      await service.applyLevelUpsFromUser({ _id: USER, level: 3, totalXp: 599, levelTarget: 600 }),
    ).toBeUndefined();
    expect(levelRewards.grantLevel).not.toHaveBeenCalled();
  });

  it('a concurrent call that lost the claim writes no rows (grants are idempotent)', async () => {
    users.setLevelIfHigher.mockResolvedValueOnce(null);
    const out = await service.applyLevelUpsFromUser({ _id: USER, level: 1, totalXp: 100, levelTarget: 100 });
    expect(out).toBeUndefined();
    expect(repo.createMany).not.toHaveBeenCalled();
  });

  it('BF69: a level reached again after a voided match pays and shows nothing a second time', async () => {
    const paid = levelRewards.grantLevel.getMockImplementation()!;
    // L12 was paid before the void; L13 is new
    levelRewards.grantLevel.mockImplementation(async (id, level) => ({
      ...(await paid(id, level)),
      created: level !== 12,
    }));
    repo.paidLevels.mockResolvedValue(new Set([12]));

    const only12 = await service.applyLevelUpsFromUser({
      _id: USER,
      level: 11,
      totalXp: 6_700,
      levelTarget: 6_600,
    });
    expect(only12).toBeUndefined();
    expect(users.setLevelIfHigher).toHaveBeenCalledWith(
      String(USER),
      12,
      expect.any(Number),
    );
    expect(repo.createMany).not.toHaveBeenCalled();

    const both = await service.applyLevelUpsFromUser({
      _id: USER,
      level: 11,
      totalXp: 7_800,
      levelTarget: 6_600,
    });
    expect(repo.createMany).toHaveBeenCalledTimes(1);
    expect(repo.createMany).toHaveBeenCalledWith([
      expect.objectContaining({ currentLevel: 13 }),
    ]);
    expect(both?.levelPopUp).toMatchObject({ current_level: 13 });
  });

  it('a retry after a crash before the rows were written still writes them', async () => {
    const paid = levelRewards.grantLevel.getMockImplementation()!;
    levelRewards.grantLevel.mockImplementation(async (id, level) => ({
      ...(await paid(id, level)),
      created: false,
    }));
    const out = await service.applyLevelUpsFromUser({
      _id: USER,
      level: 1,
      totalXp: 100,
      levelTarget: 100,
    });
    expect(out?.levelPopUp).toMatchObject({ current_level: 2 });
    expect(repo.createMany).toHaveBeenCalledTimes(1);
  });
});
