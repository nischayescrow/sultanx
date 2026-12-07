import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { TestAccountLookup } from './test-account.lookup';

const TEST = new Types.ObjectId().toString();
const REAL = new Types.ObjectId().toString();

describe('TestAccountLookup (M26d)', () => {
  let testIds: string[];
  let pack: unknown;
  let sub: unknown;
  let users: { find: jest.Mock };
  let purchases: { exists: jest.Mock };
  let subscriptions: { exists: jest.Mock };
  let lookup: TestAccountLookup;

  beforeEach(() => {
    testIds = [TEST];
    pack = null;
    sub = null;
    users = {
      find: jest.fn((filter: { _id?: { $in: Types.ObjectId[] } }) => ({
        lean: async () =>
          testIds
            .filter(
              (id) =>
                !filter._id || filter._id.$in.some((o) => String(o) === id),
            )
            .map((id) => ({ _id: new Types.ObjectId(id) })),
      })),
    };
    purchases = { exists: jest.fn(async () => pack) };
    subscriptions = { exists: jest.fn(async () => sub) };
    lookup = new TestAccountLookup(
      users as never,
      purchases as never,
      subscriptions as never,
    );
  });

  it('finds the test accounts among ids and skips non-ObjectIds', async () => {
    await expect(lookup.testIdsIn([TEST, REAL, 'bot-1'])).resolves.toEqual(
      new Set([TEST]),
    );
    await expect(lookup.testIdsIn(['bot-1'])).resolves.toEqual(new Set());
    expect(users.find).toHaveBeenCalledTimes(1);
    await expect(lookup.isTest(REAL)).resolves.toBe(false);
    await expect(lookup.allTestIds()).resolves.toHaveLength(1);
  });

  it('a real purchase is any pack or subscription not marked test (refunds count)', async () => {
    await expect(lookup.hasRealPurchase(TEST)).resolves.toBe(false);
    sub = { _id: 1 };
    await expect(lookup.hasRealPurchase(TEST)).resolves.toBe(true);
    expect(purchases.exists).toHaveBeenCalledWith({
      userId: new Types.ObjectId(TEST),
      isTest: { $ne: true },
    });
  });

  it('assertGiftable: test accounts only, never one with a real purchase', async () => {
    await expect(lookup.assertGiftable(TEST)).resolves.toBeUndefined();
    await expect(lookup.assertGiftable(REAL)).rejects.toMatchObject({
      response: { code: 'NOT_TEST_ACCOUNT' },
    });
    pack = { _id: 1 };
    await expect(lookup.assertGiftable(TEST)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(lookup.assertGiftable(TEST)).rejects.toMatchObject({
      response: { code: 'REAL_PURCHASE' },
    });
  });
});
