import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  IapPurchase,
  IapPurchaseDocument,
} from '../iap/schemas/iap-purchase.schema';
import {
  Subscription,
  SubscriptionDocument,
} from '../iap/schemas/subscription.schema';
import { User, UserDocument } from '../user/schemas/user.schema';

/**
 * M26d: which Captains are QA test accounts (`users.isTestAccount`, set only by
 * an Admin on ADM-17b). Read by every place that leaves test accounts out
 * (Customer Support #21): leaderboards, crew score, season-end rewards,
 * anti-cheat auto-close and the A/B exposure report. The flag is never cached
 * here, so a change applies on the next read.
 */
@Injectable()
export class TestAccountLookup {
  constructor(
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(IapPurchase.name)
    private readonly purchases: Model<IapPurchaseDocument>,
    @InjectModel(Subscription.name)
    private readonly subscriptions: Model<SubscriptionDocument>,
  ) {}

  /** The test accounts among `userIds` (ids that are not ObjectIds are skipped). */
  async testIdsIn(userIds: readonly string[]): Promise<Set<string>> {
    const ids = [...new Set(userIds)]
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    if (ids.length === 0) return new Set();
    const rows = await this.users
      .find({ _id: { $in: ids }, isTestAccount: true }, { _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>();
    return new Set(rows.map((r) => String(r._id)));
  }

  async isTest(userId: string): Promise<boolean> {
    return (await this.testIdsIn([userId])).has(userId);
  }

  /** Every test account (a few QA accounts; partial index `isTestAccount_true`). */
  async allTestIds(): Promise<Types.ObjectId[]> {
    const rows = await this.users
      .find({ isTestAccount: true }, { _id: 1 })
      .lean<{ _id: Types.ObjectId }[]>();
    return rows.map((r) => r._id);
  }

  /**
   * A real-money purchase on record (Server & Backend #12): any RG pack or
   * subscription the store did not mark as a test purchase, refunded ones
   * included (they were still bought).
   */
  async hasRealPurchase(userId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(userId)) return false;
    const filter = {
      userId: new Types.ObjectId(userId),
      isTest: { $ne: true },
    };
    const [pack, sub] = await Promise.all([
      this.purchases.exists(filter),
      this.subscriptions.exists(filter),
    ]);
    return Boolean(pack || sub);
  }

  /**
   * Currency #8: RC, RG and items go to flagged test accounts only, never to
   * a real account. Throws `NOT_TEST_ACCOUNT` or `REAL_PURCHASE` (403).
   */
  async assertGiftable(userId: string): Promise<void> {
    if (!(await this.isTest(userId))) {
      throw new ForbiddenException({
        code: 'NOT_TEST_ACCOUNT',
        message: 'Gifts go to test accounts only (Currency #8)',
      });
    }
    if (await this.hasRealPurchase(userId)) {
      throw new ForbiddenException({
        code: 'REAL_PURCHASE',
        message: 'This account has a real purchase; it gets no gifts',
      });
    }
  }
}
