import { Test, TestingModule } from '@nestjs/testing';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { RedisService } from '../redis/redis.service';
import { SupportService } from '../support/support.service';
import { UserRepository } from './repositories/user.repository';
import { UserAccStatus, UserRole } from './schemas/user.schema';
import { UserService } from './user.service';

const USER_ID = '6aeac08808d5b341716a6528';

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
  let userRepo: { findById: jest.Mock; update: jest.Mock };
  let redis: { del: jest.Mock; delLangKeys: jest.Mock };
  let leaderboard: { setEligibleForUser: jest.Mock };
  let support: { activeSuspension: jest.Mock };
  let role: UserRole | undefined;

  beforeEach(async () => {
    role = undefined;
    userRepo = {
      findById: jest.fn(async () => ({ _id: USER_ID, role })),
      update: jest.fn(async (_id: string, data: { accStatus?: number }) => ({
        _id: USER_ID,
        role,
        accStatus: data.accStatus ?? UserAccStatus.ACTIVE,
      })),
    };
    redis = { del: jest.fn(), delLangKeys: jest.fn() };
    leaderboard = { setEligibleForUser: jest.fn() };
    support = { activeSuspension: jest.fn().mockResolvedValue(null) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: UserRepository, useValue: userRepo },
        { provide: RedisService, useValue: redis },
        { provide: LeaderboardService, useValue: leaderboard },
        { provide: SupportService, useValue: support },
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

  describe('updateById: bannedAt (M13)', () => {
    it('block sets bannedAt and ends the session', async () => {
      await service.updateById(USER_ID, { accStatus: UserAccStatus.BLOCKED });

      expect(written().accStatus).toBe(UserAccStatus.BLOCKED);
      expect(written().bannedAt).toBeInstanceOf(Date);
      expect(redis.del).toHaveBeenCalledWith(`sessions:${USER_ID}`);
      expect(leaderboard.setEligibleForUser).toHaveBeenCalledWith(
        USER_ID,
        false,
      );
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
    });

    it('an edit without accStatus leaves bannedAt alone', async () => {
      await service.updateById(USER_ID, { firstName: 'Captain' });

      expect(written()).not.toHaveProperty('bannedAt');
      expect(support.activeSuspension).not.toHaveBeenCalled();
    });
  });
});
