import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { QaTestAccountService, qaGrantAllowed } from './qa-test-account.service';

const USER_ID = '507f1f77bcf86cd799439011';

describe('QA test accounts (BF9 §39)', () => {
  describe('qaGrantAllowed (fail closed)', () => {
    it.each([
      [{ NODE_ENV: 'development' }, true],
      [{ NODE_ENV: 'staging' }, true],
      [{ NODE_ENV: 'test' }, true],
      [{ NODE_ENV: 'production' }, false],
      [{}, false],
      [{ NODE_ENV: 'Development' }, false],
      [{ NODE_ENV: 'development', SOFT_LAUNCH: 'true' }, false],
      [{ NODE_ENV: 'staging', SOFT_LAUNCH: 'true' }, false],
    ])('%j → %s', (env, allowed) => {
      expect(qaGrantAllowed(env)).toBe(allowed);
    });
  });

  describe('QaTestAccountService', () => {
    const saved = { NODE_ENV: process.env.NODE_ENV, SOFT_LAUNCH: process.env.SOFT_LAUNCH };
    let user: { isTestAccount?: boolean } | null;
    let users: { findById: jest.Mock; updateOne: jest.Mock };
    let inventory: { grantLiveOpsDefaultSet: jest.Mock };
    let audit: { record: jest.Mock };
    let service: QaTestAccountService;

    beforeEach(() => {
      process.env.NODE_ENV = 'development';
      delete process.env.SOFT_LAUNCH;
      user = { isTestAccount: false };
      users = {
        findById: jest.fn().mockImplementation(() => ({ lean: async () => user })),
        updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
      };
      inventory = {
        grantLiveOpsDefaultSet: jest
          .fn()
          .mockResolvedValue({ added: { ownRims: 11 }, cars: 3 }),
      };
      audit = { record: jest.fn().mockResolvedValue(undefined) };
      service = new QaTestAccountService(users as never, inventory as never, audit as never);
    });

    afterAll(() => {
      process.env.NODE_ENV = saved.NODE_ENV;
      if (saved.SOFT_LAUNCH === undefined) delete process.env.SOFT_LAUNCH;
      else process.env.SOFT_LAUNCH = saved.SOFT_LAUNCH;
    });

    it('marks a test account and writes an audit row (before → after)', async () => {
      await expect(service.setTestAccount(USER_ID, true, 'QA build 12')).resolves.toEqual({
        userId: USER_ID,
        isTestAccount: true,
        changed: true,
      });
      expect(users.updateOne).toHaveBeenCalledWith(expect.anything(), {
        $set: { isTestAccount: true },
      });
      expect(audit.record).toHaveBeenCalledWith({
        target: `user:${USER_ID}:isTestAccount`,
        before: { isTestAccount: false },
        after: { isTestAccount: true },
        reason: 'QA build 12',
      });
    });

    it('refuses everything on production / soft launch / NODE_ENV unset, with no write', async () => {
      for (const env of [{ NODE_ENV: 'production' }, { NODE_ENV: undefined }, { NODE_ENV: 'staging', SOFT_LAUNCH: 'true' }]) {
        if (env.NODE_ENV === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = env.NODE_ENV;
        if ('SOFT_LAUNCH' in env) process.env.SOFT_LAUNCH = env.SOFT_LAUNCH;
        user = { isTestAccount: true };
        await expect(service.setTestAccount(USER_ID, true, null)).rejects.toThrow(ForbiddenException);
        await expect(service.grantAll(USER_ID, null)).rejects.toThrow(ForbiddenException);
        delete process.env.SOFT_LAUNCH;
      }
      expect(users.updateOne).not.toHaveBeenCalled();
      expect(inventory.grantLiveOpsDefaultSet).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('refuses "grant all" for a normal account', async () => {
      await expect(service.grantAll(USER_ID, null)).rejects.toMatchObject({
        response: { code: 'NOT_TEST_ACCOUNT' },
      });
      expect(inventory.grantLiveOpsDefaultSet).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('grants the live-ops default set to a test account and audits it', async () => {
      user = { isTestAccount: true };
      await expect(service.grantAll(USER_ID, 'smoke')).resolves.toEqual({
        userId: USER_ID,
        added: { ownRims: 11 },
        cars: 3,
      });
      expect(inventory.grantLiveOpsDefaultSet).toHaveBeenCalledWith(USER_ID);
      expect(audit.record).toHaveBeenCalledWith({
        target: `inventory:${USER_ID}:qa-grant-all`,
        before: null,
        after: { added: { ownRims: 11 }, cars: 3 },
        reason: 'smoke',
      });
    });

    it('rejects a bad id and an unknown user', async () => {
      await expect(service.setTestAccount('nope', true, null)).rejects.toThrow(BadRequestException);
      user = null;
      await expect(service.grantAll(USER_ID, null)).rejects.toThrow(NotFoundException);
    });
  });
});
