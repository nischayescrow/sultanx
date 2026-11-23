import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PlateBid,
  PlateBidDocument,
  PlateEscrow,
  PlateEscrowDocument,
} from '../schemas/plate-bid.schema';
import { PlateBidStatus, PlateEscrowStatus } from '../types/plate-auction.type';
import { MongoEntity } from '@/types/common.type';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';

export type BidRow = MongoEntity<PlateBid>;
export type EscrowRow = MongoEntity<PlateEscrow>;

const oid = (id: string | Types.ObjectId) =>
  typeof id === 'string' ? new Types.ObjectId(id) : id;

@Injectable()
export class PlateBidRepository {
  constructor(
    @InjectModel(PlateBid.name)
    private readonly bidModel: Model<PlateBidDocument>,
    @InjectModel(PlateEscrow.name)
    private readonly escrowModel: Model<PlateEscrowDocument>,
  ) {}

  // ---------------------------------------------------------------- bids

  /**
   * Reserves a bid before any RG moves. The unique idempotencyKey index makes
   * a duplicate submit fail here (E11000) instead of after the debit.
   */
  async createPending(input: {
    auctionId: string;
    userId: string;
    amount: number;
    delta: number;
    idempotencyKey: string;
  }): Promise<BidRow> {
    const doc = await this.bidModel.create({
      auctionId: oid(input.auctionId),
      userId: oid(input.userId),
      amount: input.amount,
      delta: input.delta,
      status: PlateBidStatus.PENDING,
      idempotencyKey: input.idempotencyKey,
    });
    return doc.toObject();
  }

  /** PENDING → ACTIVE once the escrow debit and the standing are written. */
  markActive(
    bidId: string,
    v: {
      walletDebitTransactionId: string | null;
      priceAfter: number;
      leading: boolean;
      auto?: { userId: string; price: number } | null;
    },
  ): Promise<BidRow | null> {
    return this.bidModel
      .findOneAndUpdate(
        { _id: bidId, status: PlateBidStatus.PENDING },
        {
          $set: {
            status: PlateBidStatus.ACTIVE,
            priceAfter: v.priceAfter,
            leading: v.leading,
            ...(v.auto
              ? { autoUserId: oid(v.auto.userId), autoPrice: v.auto.price }
              : {}),
            ...(v.walletDebitTransactionId
              ? { walletDebitTransactionId: v.walletDebitTransactionId }
              : {}),
          },
        },
        { returnDocument: 'after' },
      )
      .lean<BidRow>()
      .exec();
  }

  /** Drops a reservation whose debit never happened (frees the key for retry). */
  async deletePending(bidId: string): Promise<void> {
    await this.bidModel.deleteOne({
      _id: bidId,
      status: PlateBidStatus.PENDING,
    });
  }

  findByIdempotencyKey(idempotencyKey: string): Promise<BidRow | null> {
    return this.bidModel.findOne({ idempotencyKey }).lean<BidRow>().exec();
  }

  /** STO-25 bid feed: newest first (one row per bid action). */
  feed(auctionId: string, limit: number): Promise<BidRow[]> {
    return this.bidModel
      .find({
        auctionId: oid(auctionId),
        status: { $ne: PlateBidStatus.PENDING },
      })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<BidRow[]>()
      .exec();
  }

  findPending(auctionId: string): Promise<BidRow[]> {
    return this.bidModel
      .find({ auctionId: oid(auctionId), status: PlateBidStatus.PENDING })
      .lean<BidRow[]>()
      .exec();
  }

  /** Close: the winner's bid rows WON, everyone else's REFUNDED. */
  async settle(auctionId: string, winnerId: string | null): Promise<void> {
    const a = oid(auctionId);
    const open = { $in: [PlateBidStatus.ACTIVE, PlateBidStatus.PENDING] };
    if (winnerId) {
      await this.bidModel.updateMany(
        { auctionId: a, userId: oid(winnerId), status: open },
        { $set: { status: PlateBidStatus.WON } },
      );
    }
    await this.bidModel.updateMany(
      { auctionId: a, status: open },
      { $set: { status: PlateBidStatus.REFUNDED } },
    );
  }

  // ------------------------------------------------------------- escrows

  /** Distinct bidders per auction: one escrow row per Captain. */
  async bidderCounts(
    auctionIds: Types.ObjectId[],
  ): Promise<Map<string, number>> {
    if (auctionIds.length === 0) return new Map();
    const rows = await this.escrowModel
      .aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { auctionId: { $in: auctionIds } } },
        { $group: { _id: '$auctionId', n: { $sum: 1 } } },
      ])
      .exec();
    return new Map(rows.map((r) => [String(r._id), r.n]));
  }

  findEscrow(auctionId: string, userId: string): Promise<EscrowRow | null> {
    return this.escrowModel
      .findOne({ auctionId: oid(auctionId), userId: oid(userId) })
      .lean<EscrowRow>()
      .exec();
  }

  /** The winner's popup was seen: stamps it once; false = no won escrow here. */
  async markWinSeen(
    auctionId: string,
    userId: string,
    at: Date,
  ): Promise<boolean> {
    const filter = {
      auctionId: oid(auctionId),
      userId: oid(userId),
      status: PlateEscrowStatus.WON,
    };
    await this.escrowModel
      .updateOne({ ...filter, winSeenAt: null }, { $set: { winSeenAt: at } })
      .exec();
    return (await this.escrowModel.exists(filter).exec()) !== null;
  }

  activeEscrows(auctionId: string): Promise<EscrowRow[]> {
    return this.escrowModel
      .find({ auctionId: oid(auctionId), status: PlateEscrowStatus.ACTIVE })
      .lean<EscrowRow[]>()
      .exec();
  }

  /** Sets a Captain's max; `escrowed` is the RG now held (= max). */
  async setMax(
    auctionId: string,
    userId: string,
    max: number,
    setAt: Date,
  ): Promise<EscrowRow> {
    const doc = await this.escrowModel
      .findOneAndUpdate(
        { auctionId: oid(auctionId), userId: oid(userId) },
        {
          $set: {
            max,
            escrowed: max,
            setAt,
            status: PlateEscrowStatus.ACTIVE,
          },
        },
        { upsert: true, returnDocument: 'after' },
      )
      .lean<EscrowRow>()
      .exec();
    return doc;
  }

  settleEscrow(
    escrowId: Types.ObjectId,
    v: {
      status: PlateEscrowStatus.WON | PlateEscrowStatus.REFUNDED;
      paid: number | null;
      refunded: number;
      refundTransactionId: string | null;
    },
  ): Promise<EscrowRow | null> {
    return this.escrowModel
      .findOneAndUpdate(
        { _id: escrowId, status: PlateEscrowStatus.ACTIVE },
        { $set: { ...v, escrowed: 0 } },
        { returnDocument: 'after' },
      )
      .lean<EscrowRow>()
      .exec();
  }

  /** STO-26 My bids: newest first. */
  escrowsOf(userId: string, limit: number): Promise<EscrowRow[]> {
    return this.escrowModel
      .find({ userId: oid(userId) })
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean<EscrowRow[]>()
      .exec();
  }

  // -------------------------------------------------------------- export

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.bidModel
      .find({ userId: oid(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }

  escrowsForExport(userId: string): Promise<unknown[]> {
    return this.escrowModel
      .find({ userId: oid(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
