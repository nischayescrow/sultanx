import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import type { SubscriptionKind } from '@/modules/config/keys/subscriptions.schema';
import { IapPlatform } from '../schemas/iap-purchase.schema';
import {
  ENTITLED_STATES,
  Subscription,
  SubscriptionCard,
  SubscriptionCardDocument,
  SubscriptionDocument,
  SubscriptionReward,
  SubscriptionState,
  SubscriptionTerm,
} from '../schemas/subscription.schema';

export type SubscriptionRow = MongoEntity<Subscription>;
export type SubscriptionCardRow = MongoEntity<SubscriptionCard>;

/** Store fields written on every sync (the store is the billing authority). */
export type SubscriptionStateWrite = Pick<
  Subscription,
  | 'productId'
  | 'kind'
  | 'state'
  | 'autoRenewing'
  | 'startedAt'
  | 'expiresAt'
  | 'isTest'
  | 'usd'
  | 'lastSyncedAt'
> &
  Partial<
    Pick<Subscription, 'latestOrderId' | 'linkedPurchaseToken' | 'regionCode'>
  > & {
    userId: string;
    platform: IapPlatform;
    purchaseToken: string;
  };

@Injectable()
export class SubscriptionRepository {
  constructor(
    @InjectModel(Subscription.name)
    private readonly model: Model<SubscriptionDocument>,
  ) {}

  findByToken(
    platform: IapPlatform,
    purchaseToken: string,
  ): Promise<SubscriptionRow | null> {
    return this.model
      .findOne({ platform, purchaseToken })
      .lean<SubscriptionRow>()
      .exec();
  }

  findById(id: string): Promise<SubscriptionRow | null> {
    return this.model.findById(id).lean<SubscriptionRow>().exec();
  }

  /** Every subscription of a Captain (newest first), optionally of some kinds. */
  findByUser(
    userId: string,
    kinds?: readonly SubscriptionKind[],
  ): Promise<SubscriptionRow[]> {
    if (!Types.ObjectId.isValid(userId)) return Promise.resolve([]);
    return this.model
      .find({
        userId: new Types.ObjectId(userId),
        ...(kinds ? { kind: { $in: kinds } } : {}),
      })
      .sort({ startedAt: -1 })
      .lean<SubscriptionRow[]>()
      .exec();
  }

  /** The subscription holding a store order (a refunded term's order id). */
  findByOrderId(orderId: string): Promise<SubscriptionRow | null> {
    return this.model
      .findOne({ 'terms.orderId': orderId })
      .lean<SubscriptionRow>()
      .exec();
  }

  /** Entitled rows of a kind whose paid (or grace) period has not ended. */
  async hasEntitled(
    userId: string,
    kind: SubscriptionKind,
    now: Date,
  ): Promise<boolean> {
    if (!Types.ObjectId.isValid(userId)) return false;
    const row = await this.model
      .findOne({
        userId: new Types.ObjectId(userId),
        kind,
        replacedByToken: { $exists: false },
        state: { $in: ENTITLED_STATES },
        expiresAt: { $gt: now },
      })
      .select({ _id: 1 })
      .lean()
      .exec();
    return !!row;
  }

  /**
   * Rows to re-read from the store: entitled rows past their expiry (a
   * renewal or a lapse without a push), grace / hold rows, stale first.
   */
  findStale(now: Date, staleBefore: Date, limit: number) {
    return this.model
      .find({
        replacedByToken: { $exists: false },
        $or: [
          { state: { $in: ENTITLED_STATES }, expiresAt: { $lte: now } },
          {
            state: {
              $in: [
                SubscriptionState.GRACE,
                SubscriptionState.ON_HOLD,
                SubscriptionState.PAUSED,
              ],
            },
            lastSyncedAt: { $lte: staleBefore },
          },
        ],
      })
      .sort({ lastSyncedAt: 1 })
      .limit(limit)
      .lean<SubscriptionRow[]>()
      .exec();
  }

  /**
   * BF70 · TC-110: rows whose missed orders are not all settled (see
   * `ordersCheckedAt`) and whose period ends after `endedAfter`, replaced
   * ones included (their last renewal may be the missed one).
   */
  findOrdersUnchecked(endedAfter: Date, limit: number) {
    return this.model
      .find({
        // every state: lets the (state, expiresAt) index serve the query
        state: { $in: Object.values(SubscriptionState) },
        expiresAt: { $gte: endedAfter },
        ordersCheckedAt: { $exists: false },
      })
      .sort({ lastSyncedAt: 1 })
      .limit(limit)
      .lean<SubscriptionRow[]>()
      .exec();
  }

  /** BF70 · TC-110: the store says this order was never paid, or was refunded. */
  closeOrder(id: string, orderId: string): Promise<unknown> {
    return this.model
      .updateOne({ _id: id }, { $addToSet: { closedOrders: orderId } })
      .exec();
  }

  /** Entitled VIP rows (member rewards catch-up job). */
  findEntitledVip(now: Date, limit: number, afterId?: string) {
    return this.model
      .find({
        kind: 'vip',
        replacedByToken: { $exists: false },
        state: { $in: ENTITLED_STATES },
        expiresAt: { $gt: now },
        ...(afterId ? { _id: { $gt: new Types.ObjectId(afterId) } } : {}),
      })
      .sort({ _id: 1 })
      .limit(limit)
      .lean<SubscriptionRow[]>()
      .exec();
  }

  /**
   * BF15 · NT-004 / NT-020 audiences: Captains (ids, ascending) holding a
   * kind in one of `states` whose period has not ended, after `after`.
   */
  async userPage(
    kinds: readonly SubscriptionKind[],
    states: readonly SubscriptionState[],
    now: Date,
    after: string | null,
    limit: number,
  ): Promise<string[]> {
    const rows = await this.model
      .aggregate<{ _id: Types.ObjectId }>([
        {
          $match: {
            kind: { $in: kinds },
            state: { $in: states },
            expiresAt: { $gt: now },
            replacedByToken: { $exists: false },
            ...(after && Types.ObjectId.isValid(after)
              ? { userId: { $gt: new Types.ObjectId(after) } }
              : {}),
          },
        },
        { $group: { _id: '$userId' } },
        { $sort: { _id: 1 } },
        { $limit: limit },
      ])
      .exec();
    return rows.map((r) => String(r._id));
  }

  /** BF15 · NT-004: the subscriptions of some Captains, of some kinds. */
  findByUsers(
    userIds: readonly string[],
    kinds: readonly SubscriptionKind[],
  ): Promise<SubscriptionRow[]> {
    const ids = userIds
      .filter((u) => Types.ObjectId.isValid(u))
      .map((u) => new Types.ObjectId(u));
    if (!ids.length) return Promise.resolve([]);
    return this.model
      .find({ userId: { $in: ids }, kind: { $in: kinds } })
      .lean<SubscriptionRow[]>()
      .exec();
  }

  /** Upserts the store state by (platform, token); returns the row after. */
  async upsertState(data: SubscriptionStateWrite): Promise<SubscriptionRow> {
    const { userId, platform, purchaseToken, startedAt, ...rest } = data;
    const row = await this.model
      .findOneAndUpdate(
        { platform, purchaseToken },
        {
          $set: rest,
          $setOnInsert: {
            userId: new Types.ObjectId(userId),
            platform,
            purchaseToken,
            startedAt,
          },
        },
        { upsert: true, returnDocument: 'after' },
      )
      .lean<SubscriptionRow>()
      .exec();
    return row;
  }

  update(
    id: string,
    patch: Partial<Subscription>,
  ): Promise<SubscriptionRow | null> {
    return this.model
      .findByIdAndUpdate(id, { $set: patch }, { returnDocument: 'after' })
      .lean<SubscriptionRow>()
      .exec();
  }

  unset(id: string, fields: (keyof Subscription)[]): Promise<unknown> {
    return this.model
      .updateOne(
        { _id: id },
        { $unset: Object.fromEntries(fields.map((f) => [f, 1])) },
      )
      .exec();
  }

  /**
   * Adds a term once per order id (last, or at `position`: the terms stay in
   * order of their orders); null when the order is already there.
   */
  addTerm(
    id: string,
    term: SubscriptionTerm,
    position?: number,
  ): Promise<SubscriptionRow | null> {
    return this.model
      .findOneAndUpdate(
        { _id: id, 'terms.orderId': { $ne: term.orderId } },
        {
          $push: {
            terms:
              position === undefined
                ? term
                : { $each: [term], $position: position },
          },
        },
        { returnDocument: 'after' },
      )
      .lean<SubscriptionRow>()
      .exec();
  }

  setTermFields(
    id: string,
    orderId: string,
    fields: Partial<SubscriptionTerm>,
  ): Promise<unknown> {
    const set = Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [`terms.$.${k}`, v]),
    );
    return this.model
      .updateOne({ _id: id, 'terms.orderId': orderId }, { $set: set })
      .exec();
  }

  /**
   * Moves a term's claim count from `from` to `to` only when it is still at
   * `from` (a concurrent claim loses). True when this call moved it.
   */
  async advanceClaimed(
    id: string,
    orderId: string,
    from: number,
    to: number,
    at: Date,
    session?: ClientSession,
  ): Promise<boolean> {
    const res = await this.model
      .updateOne(
        { _id: id, terms: { $elemMatch: { orderId, claimed: from } } },
        { $set: { 'terms.$.claimed': to, 'terms.$.lastClaimAt': at } },
        { session },
      )
      .exec();
    return res.modifiedCount === 1;
  }

  pushReward(
    id: string,
    orderId: string,
    reward: SubscriptionReward,
  ): Promise<unknown> {
    return this.model
      .updateOne(
        { _id: id, 'terms.orderId': orderId },
        { $push: { 'terms.$.rewards': reward } },
      )
      .exec();
  }

  /** Marks a term's reward revoked (refund). */
  markRewardRevoked(
    id: string,
    orderId: string,
    code: string,
    at: Date,
  ): Promise<unknown> {
    return this.model
      .updateOne(
        { _id: id },
        { $set: { 'terms.$[t].rewards.$[r].revokedAt': at } },
        {
          arrayFilters: [
            { 't.orderId': orderId },
            { 'r.code': code, 'r.revokedAt': { $exists: false } },
          ],
        },
      )
      .exec();
  }
}

@Injectable()
export class SubscriptionCardRepository {
  constructor(
    @InjectModel(SubscriptionCard.name)
    private readonly model: Model<SubscriptionCardDocument>,
  ) {}

  find(userId: string): Promise<SubscriptionCardRow | null> {
    if (!Types.ObjectId.isValid(userId)) return Promise.resolve(null);
    return this.model
      .findOne({ userId: new Types.ObjectId(userId) })
      .lean<SubscriptionCardRow>()
      .exec();
  }

  upsert(
    userId: string,
    patch: Partial<
      Pick<
        SubscriptionCard,
        'shownAt' | 'shownForMatchId' | 'lastKind' | 'dismissedUntil'
      >
    >,
  ): Promise<SubscriptionCardRow | null> {
    return this.model
      .findOneAndUpdate(
        { userId: new Types.ObjectId(userId) },
        {
          $set: patch,
          $setOnInsert: { userId: new Types.ObjectId(userId) },
        },
        { upsert: true, returnDocument: 'after' },
      )
      .lean<SubscriptionCardRow>()
      .exec();
  }
}
