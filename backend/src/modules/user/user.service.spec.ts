import { Test, TestingModule } from '@nestjs/testing';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { RedisService } from '../redis/redis.service';
import { GameApiService } from '../game-api/game-api.service';
import { SupportService } from '../support/support.service';
import { UserRepository } from './repositories/user.repository';
import { UserAccStatus, UserRole } from './schemas/user.schema';
import { UserService } from './user.service';

const USER_ID = '6aeac08808d5b341716a6528';
const PLAYER_ID = '4829105736';
const AUTH = 'Bearer staff-token';

/** Any other dependency: every method resolves to undefined. */
const autoMock = () =>
  new Proxy(
    {},
    {
      get: (_target, prop) =>
        prop === 'then' ? undefined : jest.fn().mockResolvedValue(undefined),
    },
  );

describe('UserService', () => {
  let service: UserService;
  let userRepo: {
    findById: jest.Mock;
    update: jest.Mock;
    isFirstNameTaken: jest.Mock;
  };
  let redis: { del: jest.Mock; delLangKeys: jest.Mock };
  let leaderboard: { setEligibleForUser: jest.Mock };
  let support: { activeSuspension: jest.Mock };
  let gameApi: { post: jest.Mock };
  let role: UserRole | undefined;
  let accStatus: UserAccStatus;

  beforeEach(async () => {
    role = undefined;
    accStatus = UserAccStatus.ACTIVE;
    userRepo = {
      findById: jest.fn(async () => ({
        _id: USER_ID,
        role,
        playerId: PLAYER_ID,
        accStatus,
      })),
      update: jest.fn(async (_id: string, data: { accStatus?: number }) => ({
        _id: USER_ID,
        role,
        accStatus: data.accStatus ?? UserAccStatus.ACTIVE,
      })),
      isFirstNameTaken: jest.fn().mockResolvedValue(false),
    };
    redis = { del: jest.fn(), delLangKeys: jest.fn() };
    leaderboard = { setEligibleForUser: jest.fn() };
    support = { activeSuspension: jest.fn().mockResolvedValue(null) };
    gameApi = {
      post: jest.fn().mockResolvedValue({ data: { case_no: 'SX-BAN-30010' } }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: UserRepository, useValue: userRepo },
        { provide: RedisService, useValue: redis },
        { provide: LeaderboardService, useValue: leaderboard },
        { provide: SupportService, useValue: support },
        { provide: GameApiService, useValue: gameApi },
      ],
    })
      .useMocker(autoMock)
      .compile();

    service = module.get<UserService>(UserService);
    jest
      .spyOn(
        service as unknown as { toFullDocument: () => Promise<unknown> },
        'toFullDocument',
      )
      .mockResolvedValue({});
  });

  const written = () =>
    userRepo.update.mock.calls[0][1] as {
      accStatus?: UserAccStatus;
      bannedAt?: Date | null;
    };

  describe('updateById: unique Username (M21)', () => {
    it('a name another account uses is a 409 USERNAME_TAKEN, before any ban or write', async () => {
      userRepo.isFirstNameTaken.mockResolvedValue(true);

      await expect(
        service.updateById(USER_ID, {
          firstName: ' Falcon7 ',
          accStatus: UserAccStatus.BLOCKED,
          ban_reason: 'cheating',
        }),
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'USERNAME_TAKEN' },
      });

      expect(userRepo.isFirstNameTaken).toHaveBeenCalledWith(
        'Falcon7',
        USER_ID,
      );
      expect(gameApi.post).not.toHaveBeenCalled();
      expect(userRepo.update).not.toHaveBeenCalled();
    });

    it('a name taken between the check and the write (E11000) is a 409 too', async () => {
      userRepo.update.mockRejectedValue(
        Object.assign(new Error('E11000'), {
          code: 11000,
          keyPattern: { firstName: 1 },
        }),
      );

      await expect(
        service.updateById(USER_ID, { firstName: 'Falcon7' }),
      ).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('updateById: bannedAt (M13)', () => {
    it('block on a Captain needs a reason category (Customer Support rule 17)', async () => {
      await expect(
        service.updateById(USER_ID, { accStatus: UserAccStatus.BLOCKED }),
      ).rejects.toThrow('Pick a reason category to block a Captain.');

      expect(gameApi.post).not.toHaveBeenCalled();
      expect(userRepo.update).not.toHaveBeenCalled();
    });

    it('block with a reason opens a permanent case through DriftGame and ends the session', async () => {
      const res = await service.updateById(
        USER_ID,
        {
          accStatus: UserAccStatus.BLOCKED,
          ban_reason: 'cheating',
          ban_note: '  wall hack  ',
        },
        'another-admin',
        UserRole.SUPPORT,
        AUTH,
      );

      expect(gameApi.post).toHaveBeenCalledWith(
        `/support/admin/players/${PLAYER_ID}/ban`,
        AUTH,
        { reason: 'cheating', note: 'wall hack' },
      );
      expect(written().accStatus).toBe(UserAccStatus.BLOCKED);
      expect(written()).not.toHaveProperty('bannedAt');
      expect(written()).not.toHaveProperty('ban_reason');
      expect(written()).not.toHaveProperty('ban_note');
      expect(res.message).toContain('SX-BAN-30010');
      expect(redis.del).toHaveBeenCalledWith(`sessions:${USER_ID}`);
      expect(leaderboard.setEligibleForUser).toHaveBeenCalledWith(
        USER_ID,
        false,
      );
    });

    it('saving a Captain who is already suspended opens no second case', async () => {
      accStatus = UserAccStatus.BLOCKED;
      support.activeSuspension.mockResolvedValue({
        caseNo: 'SX-BAN-30010',
        endsAt: null,
      });

      await service.updateById(USER_ID, {
        firstName: 'Captain',
        accStatus: UserAccStatus.BLOCKED,
      });

      expect(gameApi.post).not.toHaveBeenCalled();
      expect(written().accStatus).toBe(UserAccStatus.BLOCKED);
      expect(written()).not.toHaveProperty('bannedAt');
    });

    it('a legacy block saved without a reason is left as it is', async () => {
      accStatus = UserAccStatus.BLOCKED;

      await service.updateById(USER_ID, {
        firstName: 'Captain',
        accStatus: UserAccStatus.BLOCKED,
      });

      expect(gameApi.post).not.toHaveBeenCalled();
      expect(written()).not.toHaveProperty('bannedAt');
    });

    it('a game error stops the block', async () => {
      gameApi.post.mockRejectedValue(
        new Error('The game server did not answer'),
      );

      await expect(
        service.updateById(USER_ID, {
          accStatus: UserAccStatus.BLOCKED,
          ban_reason: 'harassment',
        }),
      ).rejects.toThrow('The game server did not answer');
      expect(userRepo.update).not.toHaveBeenCalled();
    });

    it('unblock clears bannedAt and reactivates when there is no suspension', async () => {
      const res = await service.updateById(USER_ID, {
        accStatus: UserAccStatus.ACTIVE,
      });

      expect(support.activeSuspension).toHaveBeenCalledWith(USER_ID);
      expect(written().accStatus).toBe(UserAccStatus.ACTIVE);
      expect(written().bannedAt).toBeNull();
      expect(res.message).toBe('User updated successfully');
      expect(leaderboard.setEligibleForUser).toHaveBeenCalledWith(
        USER_ID,
        true,
      );
    });

    it('unblock with an active suspension clears bannedAt but keeps the account blocked', async () => {
      support.activeSuspension.mockResolvedValue({
        caseNo: 'SX-BAN-30005',
        endsAt: new Date('2026-11-07T05:21:00Z'),
      });

      const res = await service.updateById(USER_ID, {
        accStatus: UserAccStatus.ACTIVE,
      });

      expect(written().accStatus).toBe(UserAccStatus.BLOCKED);
      expect(written().bannedAt).toBeNull();
      expect(res.message).toContain(
        'stays suspended until 2026-11-07 05:21 UTC',
      );
      expect(res.message).toContain('SX-BAN-30005');
      expect(leaderboard.setEligibleForUser).toHaveBeenCalledWith(
        USER_ID,
        false,
      );
    });

    it('unblock with a permanent suspension says so', async () => {
      support.activeSuspension.mockResolvedValue({
        caseNo: 'SX-BAN-30006',
        endsAt: null,
      });

      const res = await service.updateById(USER_ID, {
        accStatus: UserAccStatus.ACTIVE,
      });

      expect(written().accStatus).toBe(UserAccStatus.BLOCKED);
      expect(res.message).toContain('stays suspended permanently');
    });

    it('staff deactivate (StaffService.setActive) sets bannedAt', async () => {
      role = UserRole.SUPPORT;

      await service.updateById(
        USER_ID,
        { accStatus: UserAccStatus.BLOCKED },
        'another-admin',
        UserRole.ADMIN,
      );

      expect(written().bannedAt).toBeInstanceOf(Date);
      expect(support.activeSuspension).not.toHaveBeenCalled();
      expect(gameApi.post).not.toHaveBeenCalled();
    });

    it('an edit without accStatus leaves bannedAt alone', async () => {
      await service.updateById(USER_ID, { firstName: 'Captain' });

      expect(written()).not.toHaveProperty('bannedAt');
      expect(support.activeSuspension).not.toHaveBeenCalled();
    });
  });
});
