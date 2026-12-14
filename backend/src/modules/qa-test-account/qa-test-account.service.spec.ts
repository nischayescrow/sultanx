import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { CATALOG } from '../catalog/catalog.data';
import type { CatalogItem } from '../catalog/catalog.data';
import { RewardGrantKind } from '../reward-grant/schemas/reward-grant.schema';
import { UserAccStatus } from '../user/schemas/user.schema';
import { LedgerAsset, WalletCurrency, WalletSource } from '../wallet/types/wallet.type';
import { catalogItem } from '../catalog/catalog.data';
import {
  giftableItem,
  isKitPart,
  QaTestAccountService,
  qaGrantAllowed,
} from './qa-test-account.service';

const USER_ID = '507f1f77bcf86cd799439011';
const ACTOR = '507f1f77bcf86cd799439099';

describe('QA test accounts (BF9 §39, M26d)', () => {
  describe('qaGrantAllowed (BF9 grant all only; fail closed)', () => {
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

  describe('giftableItem', () => {
    const base = CATALOG.items.find(
      (i) =>
        i.type !== null &&
        i.assetId !== null &&
        i.type !== AssetType.CURRENCY &&
        i.type !== AssetType.XP &&
        !i.lifecycle,
    ) as CatalogItem;

    it('takes a published item and a Rename Card', () => {
      expect(giftableItem(base)).toBe(true);
      expect(
        giftableItem({ ...base, code: 'RNC-001', type: null, assetId: null }),
      ).toBe(true);
    });

    it('refuses draft / archived items, currency, XP and unknown ids', () => {
      expect(giftableItem({ ...base, lifecycle: 'draft' })).toBe(false);
      expect(giftableItem({ ...base, lifecycle: 'archived' })).toBe(false);
      expect(giftableItem({ ...base, type: AssetType.CURRENCY })).toBe(false);
      expect(giftableItem({ ...base, type: AssetType.XP })).toBe(false);
      expect(giftableItem({ ...base, type: null, assetId: null })).toBe(false);
      expect(giftableItem(undefined)).toBe(false);
    });

    // BF61 item 6: Store Catalog #2 / #9, Car Instance & Kit Model #6.
    it('refuses car kit parts (CAR-004-K2), keeps the car (CAR-004)', () => {
      const kit = catalogItem('CAR-004-K2');
      expect(kit).toBeDefined();
      expect(isKitPart(kit)).toBe(true);
      expect(giftableItem(kit)).toBe(false);
      expect(giftableItem(catalogItem('CAR-004'))).toBe(true);
      expect(isKitPart(catalogItem('CAR-004'))).toBe(false);
      // By id too (e.g. an admin-added item without the source).
      expect(isKitPart({ ...base, code: 'CAR-M01-K1', source: 'store' })).toBe(true);
    });
  });

  describe('QaTestAccountService', () => {
    const saved = {
      NODE_ENV: process.env.NODE_ENV,
      SOFT_LAUNCH: process.env.SOFT_LAUNCH,
    };
    let user: {
      isTestAccount?: boolean;
      role?: number | null;
      accStatus?: UserAccStatus;
    } | null;
    let isTest: boolean;
    let realPurchase: boolean;
    let users: { findById: jest.Mock; updateOne: jest.Mock };
    let inventory: { grantLiveOpsDefaultSet: jest.Mock };
    let audit: { record: jest.Mock };
    let lookup: { hasRealPurchase: jest.Mock; assertGiftable: jest.Mock };
    let wallet: { applyCredit: jest.Mock; grant: jest.Mock };
    let grants: { grant: jest.Mock };
    let leaderboards: { setEligibleForUser: jest.Mock };
    let analytics: { forget: jest.Mock };
    let crewMembers: { findCrewIdByUserId: jest.Mock };
    let crewScores: { refreshQuietly: jest.Mock };
    let service: QaTestAccountService;

    beforeEach(() => {
      process.env.NODE_ENV = 'development';
      delete process.env.SOFT_LAUNCH;
      user = { isTestAccount: false, role: null, accStatus: UserAccStatus.ACTIVE };
      isTest = false;
      realPurchase = false;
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
      lookup = {
        hasRealPurchase: jest.fn().mockImplementation(async () => realPurchase),
        assertGiftable: jest.fn().mockImplementation(async () => {
          if (!isTest) throw new ForbiddenException({ code: 'NOT_TEST_ACCOUNT' });
          if (realPurchase) throw new ForbiddenException({ code: 'REAL_PURCHASE' });
        }),
      };
      wallet = {
        applyCredit: jest.fn().mockImplementation(async (input) => ({
          amount: input.amount,
          balanceAfter: input.amount + 100,
          idempotentReplay: false,
        })),
        grant: jest.fn().mockImplementation(async (input) => ({
          transactionId: 'trx-lxp',
          asset: input.asset,
          base: input.amount,
          granted: input.amount,
          prosperityIndex: null,
          idempotentReplay: false,
        })),
      };
      grants = {
        grant: jest.fn().mockImplementation(async (input) => ({
          created: true,
          item: { itemCode: input.item.itemCode, status: 'granted' },
        })),
      };
      leaderboards = { setEligibleForUser: jest.fn().mockResolvedValue(undefined) };
      analytics = { forget: jest.fn() };
      crewMembers = { findCrewIdByUserId: jest.fn().mockResolvedValue('crew-1') };
      crewScores = { refreshQuietly: jest.fn().mockResolvedValue(undefined) };
      service = new QaTestAccountService(
        users as never,
        inventory as never,
        audit as never,
        lookup as never,
        wallet as never,
        grants as never,
        leaderboards as never,
        analytics as never,
        crewMembers as never,
        crewScores as never,
      );
    });

    afterAll(() => {
      process.env.NODE_ENV = saved.NODE_ENV;
      if (saved.SOFT_LAUNCH === undefined) delete process.env.SOFT_LAUNCH;
      else process.env.SOFT_LAUNCH = saved.SOFT_LAUNCH;
    });

    describe('flag', () => {
      it('marks a test account, audits it and applies the exclusions at once', async () => {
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
        expect(leaderboards.setEligibleForUser).toHaveBeenCalledWith(USER_ID, false);
        expect(analytics.forget).toHaveBeenCalledWith(USER_ID);
        expect(crewScores.refreshQuietly).toHaveBeenCalledWith('crew-1');
      });

      it('clearing the flag puts an active Captain back on the boards', async () => {
        user = { isTestAccount: true, role: null, accStatus: UserAccStatus.ACTIVE };
        await service.setTestAccount(USER_ID, false, null);
        expect(leaderboards.setEligibleForUser).toHaveBeenCalledWith(USER_ID, true);
      });

      it('refuses the flag on an account with a real purchase (no write)', async () => {
        realPurchase = true;
        await expect(service.setTestAccount(USER_ID, true, null)).rejects.toThrow(
          ConflictException,
        );
        expect(users.updateOne).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
      });

      it('a follow-up failure never undoes the saved flag', async () => {
        leaderboards.setEligibleForUser.mockRejectedValue(new Error('redis down'));
        await expect(service.setTestAccount(USER_ID, true, null)).resolves.toMatchObject({
          isTestAccount: true,
        });
        expect(analytics.forget).toHaveBeenCalled();
      });

      it('no change → no follow-ups', async () => {
        user = { isTestAccount: true };
        await service.setTestAccount(USER_ID, true, null);
        expect(leaderboards.setEligibleForUser).not.toHaveBeenCalled();
      });

      it('status shows the flag and the real-purchase block', async () => {
        user = { isTestAccount: true };
        realPurchase = true;
        await expect(service.status(USER_ID)).resolves.toEqual({
          userId: USER_ID,
          isTestAccount: true,
          realPurchase: true,
        });
      });
    });

    describe('gifts (Currency #8)', () => {
      it('lists only giftable catalog items', () => {
        const items = service.giftItems();
        expect(items.length).toBeGreaterThan(0);
        for (const i of items) {
          expect(i.type).not.toBe(AssetType.CURRENCY);
          expect(i.type).not.toBe(AssetType.XP);
        }
      });

      it('BF61 item 6: the picker list has no kit part and still has CAR-004', () => {
        const ids = service.giftItems().map((i) => i.id);
        expect(ids).toContain('CAR-004');
        expect(ids.filter((id) => /-K\d+$/.test(id))).toEqual([]);
      });

      it('BF61 item 6: gifting CAR-004-K2 is refused with KIT_PART_NOT_GIFTABLE and writes nothing', async () => {
        isTest = true;
        await expect(
          service.gift(
            USER_ID,
            { rc: 100, itemId: 'CAR-004-K2', reason: 'x y z', idempotencyKey: 'abcd1234' },
            ACTOR,
          ),
        ).rejects.toMatchObject({ response: { code: 'KIT_PART_NOT_GIFTABLE' } });
        expect(wallet.applyCredit).not.toHaveBeenCalled();
        expect(grants.grant).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
      });

      it('gives RC, RG and an item to a test account through the ledger and grants', async () => {
        isTest = true;
        const id = service.giftItems()[0].id;
        const result = await service.gift(
          USER_ID,
          { rc: 500, rg: 50, itemId: id, reason: 'TC-120 setup', idempotencyKey: 'abcd1234' },
          ACTOR,
        );
        expect(wallet.applyCredit).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: USER_ID,
            currency: 'RC',
            amount: 500,
            source: WalletSource.ADMIN,
            referenceType: 'test_gift',
            idempotencyKey: `test_gift:${USER_ID}:abcd1234:RC`,
            meta: { reason: 'TC-120 setup', actorId: ACTOR },
          }),
        );
        expect(wallet.applyCredit).toHaveBeenCalledWith(
          expect.objectContaining({ currency: 'RG', amount: 50 }),
        );
        expect(grants.grant).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: USER_ID,
            kind: RewardGrantKind.TEST_GIFT,
            grantKey: `test_gift:${USER_ID}:abcd1234:item`,
            item: expect.objectContaining({ itemCode: id }),
          }),
        );
        expect(result.item).toEqual({ id, status: 'granted', replay: false });
        expect(audit.record).toHaveBeenCalledWith(
          expect.objectContaining({
            target: `user:${USER_ID}:test-gift`,
            reason: 'TC-120 setup',
          }),
        );
      });

      it('gives LXP through the ledger grant (level-ups and level rewards as normal)', async () => {
        isTest = true;
        const result = await service.gift(
          USER_ID,
          { lxp: 4900, reason: 'TC-300 level 12', idempotencyKey: 'abcd1234' },
          ACTOR,
        );
        expect(wallet.grant).toHaveBeenCalledWith({
          userId: USER_ID,
          asset: LedgerAsset.LXP,
          amount: 4900,
          source: WalletSource.ADMIN,
          referenceType: 'test_gift',
          idempotencyKey: `test_gift:${USER_ID}:abcd1234:LXP`,
          meta: { reason: 'TC-300 level 12', actorId: ACTOR },
        });
        expect(wallet.applyCredit).not.toHaveBeenCalled();
        expect(result.lxp).toEqual({ amount: 4900, replay: false });
        expect(audit.record).toHaveBeenCalledWith(
          expect.objectContaining({
            target: `user:${USER_ID}:test-gift`,
            after: expect.objectContaining({ lxp: 4900 }),
          }),
        );
      });

      it('refuses LXP to a real account with no write', async () => {
        await expect(
          service.gift(USER_ID, { lxp: 100, reason: 'x y z', idempotencyKey: 'abcd1234' }, ACTOR),
        ).rejects.toMatchObject({ response: { code: 'NOT_TEST_ACCOUNT' } });
        expect(wallet.grant).not.toHaveBeenCalled();
      });

      it('refuses a normal account and an account with a real purchase', async () => {
        await expect(
          service.gift(USER_ID, { rc: 10, reason: 'x y z', idempotencyKey: 'abcd1234' }, ACTOR),
        ).rejects.toMatchObject({ response: { code: 'NOT_TEST_ACCOUNT' } });
        isTest = true;
        realPurchase = true;
        await expect(
          service.gift(USER_ID, { rg: 10, reason: 'x y z', idempotencyKey: 'abcd1234' }, ACTOR),
        ).rejects.toMatchObject({ response: { code: 'REAL_PURCHASE' } });
        expect(wallet.applyCredit).not.toHaveBeenCalled();
        expect(grants.grant).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
      });

      it('refuses an empty gift and an item that is not giftable', async () => {
        isTest = true;
        await expect(
          service.gift(USER_ID, { reason: 'x y z', idempotencyKey: 'abcd1234' }, ACTOR),
        ).rejects.toThrow(BadRequestException);
        await expect(
          service.gift(
            USER_ID,
            { itemId: 'NOPE-999', reason: 'x y z', idempotencyKey: 'abcd1234' },
            ACTOR,
          ),
        ).rejects.toMatchObject({ response: { code: 'ITEM_NOT_GIFTABLE' } });
        expect(wallet.applyCredit).not.toHaveBeenCalled();
      });

      it('a replayed key writes no second audit row', async () => {
        isTest = true;
        wallet.applyCredit.mockImplementation(async (input) => ({
          amount: input.amount,
          balanceAfter: 600,
          idempotentReplay: true,
        }));
        const result = await service.gift(
          USER_ID,
          { rc: 500, reason: 'retry', idempotencyKey: 'abcd1234' },
          ACTOR,
        );
        expect(result.rc).toEqual({ amount: 500, balanceAfter: 600, replay: true });
        expect(audit.record).not.toHaveBeenCalled();
      });
    });

    describe('production (Maulik §87.1: no environment block on the flag and gifts)', () => {
      beforeEach(() => {
        process.env.NODE_ENV = 'production';
        process.env.SOFT_LAUNCH = 'true';
      });

      it('allows the flag on a clean account and refuses it after a real purchase', async () => {
        await expect(service.setTestAccount(USER_ID, true, 'QA prod smoke')).resolves.toMatchObject({
          isTestAccount: true,
          changed: true,
        });
        expect(users.updateOne).toHaveBeenCalledTimes(1);

        user = { isTestAccount: false, role: null, accStatus: UserAccStatus.ACTIVE };
        realPurchase = true;
        await expect(service.setTestAccount(USER_ID, true, null)).rejects.toMatchObject({
          response: { code: 'REAL_PURCHASE' },
        });
        expect(users.updateOne).toHaveBeenCalledTimes(1);
      });

      it('gives to a flagged account and refuses a real one', async () => {
        await expect(
          service.gift(USER_ID, { rc: 10, reason: 'x y z', idempotencyKey: 'abcd1234' }, ACTOR),
        ).rejects.toMatchObject({ response: { code: 'NOT_TEST_ACCOUNT' } });
        isTest = true;
        await expect(
          service.gift(USER_ID, { rc: 10, reason: 'x y z', idempotencyKey: 'abcd1234' }, ACTOR),
        ).resolves.toMatchObject({ rc: { amount: 10 } });
        expect(wallet.applyCredit).toHaveBeenCalledTimes(1);
      });

      it('"grant all" (BF9) stays dev / staging only, with no write', async () => {
        user = { isTestAccount: true };
        isTest = true;
        await expect(service.grantAll(USER_ID, null)).rejects.toThrow(ForbiddenException);
        delete process.env.NODE_ENV;
        delete process.env.SOFT_LAUNCH;
        await expect(service.grantAll(USER_ID, null)).rejects.toThrow(ForbiddenException);
        expect(inventory.grantLiveOpsDefaultSet).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
      });
    });

    describe('deprecated wallet/admin/credit alias (Maulik §87.3)', () => {
      const body = {
        user_id: USER_ID,
        currency: WalletCurrency.RG,
        amount: 50,
        reason: 'store outage refund',
        idempotency_key: 'tkt-000123',
      };

      it('runs the gift path: same key, same reason log, old answer, logged as deprecated', async () => {
        isTest = true;
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
        const result = await service.legacyCredit(body, ACTOR);
        expect(result).toMatchObject({ amount: 50, idempotentReplay: false });
        expect(wallet.applyCredit).toHaveBeenCalledTimes(1);
        expect(wallet.applyCredit).toHaveBeenCalledWith(
          expect.objectContaining({
            currency: 'RG',
            amount: 50,
            source: WalletSource.ADMIN,
            referenceType: 'test_gift',
            idempotencyKey: `test_gift:${USER_ID}:tkt-000123:RG`,
            meta: { reason: 'store outage refund', actorId: ACTOR },
          }),
        );
        expect(audit.record).toHaveBeenCalledWith(
          expect.objectContaining({
            target: `user:${USER_ID}:test-gift`,
            reason: 'store outage refund',
          }),
        );
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('WALLET_ADMIN_CREDIT_DEPRECATED'),
        );
        warn.mockRestore();
      });

      it('refuses a real account with no write', async () => {
        const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
        await expect(
          service.legacyCredit({ ...body, currency: WalletCurrency.RC }, ACTOR),
        ).rejects.toMatchObject({ response: { code: 'NOT_TEST_ACCOUNT' } });
        expect(wallet.applyCredit).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
        warn.mockRestore();
      });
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
      isTest = true;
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
