import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { ClientSession } from 'mongoose';
import type { MongoEntity } from '@/types/common.type';
import {
  BattlePassPurchase,
  BattlePassState,
} from '../schemas/battle-pass-state.schema';
import type { PassTrack } from '../battle-pass.rules';

export type BattlePassStateRow = MongoEntity<BattlePassState>;

@Injectable()
export class BattlePassStateRepository {
  constructor(
    @InjectModel(BattlePassState.name)
    private readonly model: Model<BattlePassState>,
  ) {}

  private key(userId: string, passId: string) {
    return { userId: new Types.ObjectId(userId), passId };
  }

  async find(
    userId: string,
    passId: string,
  ): Promise<BattlePassStateRow | null> {
    return this.model.findOne(this.key(userId, passId)).lean();
  }

  /** The row, created empty on first read (upsert, so parallel reads make one). */
  async ensure(userId: string, passId: string): Promise<BattlePassStateRow> {
    try {
      return await this.model
        .findOneAndUpdate(
          this.key(userId, passId),
          { $setOnInsert: this.key(userId, passId) },
          { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
        )
        .lean<BattlePassStateRow>()
        .orFail();
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        return this.model
          .findOne(this.key(userId, passId))
          .lean<BattlePassStateRow>()
          .orFail();
      }
      throw error;
    }
  }

  /** Adds ledger BPXP once per ledger key (a replayed grant changes nothing). */
  async addBpxp(
    userId: string,
    passId: string,
    ledgerKey: string,
    amount: number,
  ): Promise<boolean> {
    await this.ensure(userId, passId);
    const res = await this.model.updateOne(
      { ...this.key(userId, passId), bpxpKeys: { $ne: ledgerKey } },
      { $inc: { bpxp: amount }, $push: { bpxpKeys: ledgerKey } },
    );
    return res.modifiedCount === 1;
  }

  /** Marks a tier claimed; false when it already was (a parallel claim). */
  async markClaimed(
    userId: string,
    passId: string,
    track: PassTrack,
    tier: number,
  ): Promise<boolean> {
    const field = track === 'premium' ? 'claimedPremium' : 'claimedFree';
    const res = await this.model.updateOne(
      { ...this.key(userId, passId), [field]: { $ne: tier } },
      { $push: { [field]: tier } },
    );
    return res.modifiedCount === 1;
  }

  /**
   * Records a paid Premium unlock or catch-up once per purchase key; false when
   * nothing changed (key already recorded, Premium already owned, or the
   * catch-up would pass `maxTiersBought`). With a session it runs inside the
   * M17 purchase transaction (the row already exists: the caller ensured it).
   */
  async applyPurchase(
    userId: string,
    passId: string,
    purchase: BattlePassPurchase,
    maxTiersBought: number,
    session: ClientSession | null = null,
    /**
     * Catch-up (Rules #8 cap): the number of purchases the price was worked
     * out from; another purchase in between makes this write miss (conflict,
     * nothing charged), so two buys at once never pass the catch-up cap.
     */
    expectPurchases: number | null = null,
  ): Promise<boolean> {
    if (!session) await this.ensure(userId, passId);
    const filter: Record<string, unknown> = {
      ...this.key(userId, passId),
      'purchases.key': { $ne: purchase.key },
    };
    if (expectPurchases != null) filter.purchases = { $size: expectPurchases };
    const update: Record<string, unknown> = { $push: { purchases: purchase } };
    // Premium / Premium Plus: the reward payout is owed from this write on (§31).
    const owed = purchase.payTo != null ? { payoutPending: true } : {};
    if (purchase.kind === 'premium') {
      filter.premium = false;
      update.$set = { premium: true, premiumAt: purchase.at, ...owed };
    } else if (purchase.kind === 'premium_plus') {
      // Premium + its tiers in one write: still not Premium, and the tiers fit.
      filter.premium = false;
      filter.tiersBought = { $lte: maxTiersBought - purchase.tiers };
      update.$set = { premium: true, premiumAt: purchase.at, ...owed };
      update.$inc = { tiersBought: purchase.tiers };
    } else {
      filter.tiersBought = { $lte: maxTiersBought - purchase.tiers };
      update.$inc = { tiersBought: purchase.tiers };
    }
    const res = await this.model.updateOne(filter, update, {
      session: session ?? undefined,
    });
    return res.modifiedCount === 1;
  }

  /** Rows with a purchase payout still owed (one Captain, or the sweep's oldest first). */
  findPayoutPending(
    userId: string | null,
    limit = 100,
  ): Promise<BattlePassStateRow[]> {
    const filter: Record<string, unknown> = { payoutPending: true };
    if (userId) filter.userId = new Types.ObjectId(userId);
    return this.model
      .find(filter)
      .sort({ updatedAt: 1 })
      .limit(limit)
      .lean<BattlePassStateRow[]>()
      .exec();
  }

  /**
   * Clears the flag once the payout is complete; only while no purchase was
   * added since the row was read (`purchases` still has `count` entries).
   */
  async clearPayoutPending(
    userId: string,
    passId: string,
    count: number,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      {
        ...this.key(userId, passId),
        payoutPending: true,
        purchases: { $size: count },
      },
      { $set: { payoutPending: false } },
    );
    return res.modifiedCount === 1;
  }

  /**
   * Battle Pass #26: rows of passes whose grace week has ended that are not
   * settled yet (oldest first; a row without the field counts as unsettled).
   */
  findGraceUnsettled(
    passIds: readonly string[],
    limit = 200,
  ): Promise<BattlePassStateRow[]> {
    if (!passIds.length) return Promise.resolve([]);
    return this.model
      .find({ passId: { $in: [...passIds] }, graceSettledAt: null })
      .sort({ _id: 1 })
      .limit(limit)
      .lean<BattlePassStateRow[]>()
      .exec();
  }

  /** Marks the row settled after the grace-end auto-grant. */
  async markGraceSettled(
    userId: string,
    passId: string,
    at: Date,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      { ...this.key(userId, passId), graceSettledAt: null },
      { $set: { graceSettledAt: at } },
    );
    return res.modifiedCount === 1;
  }

  findPurchase(
    userId: string,
    passId: string,
    key: string,
  ): Promise<BattlePassStateRow | null> {
    return this.model
      .findOne({ ...this.key(userId, passId), 'purchases.key': key })
      .lean();
  }

  /** SET-14 export hook. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.model
      .find({ userId: new Types.ObjectId(userId) })
      .select({ bpxpKeys: 0 })
      .lean<unknown[]>()
      .exec();
  }

  deleteByUserId(userId: string): Promise<{ deletedCount: number }> {
    return this.model
      .deleteMany({ userId: new Types.ObjectId(userId) })
      .exec()
      .then((r) => ({ deletedCount: r.deletedCount ?? 0 }));
  }
}
