import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PlateAuction,
  PlateAuctionDocument,
} from '../schemas/plate-auction.schema';
import {
  PlateAuctionCloseReason,
  PlateAuctionKind,
  PlateAuctionStatus,
} from '../types/plate-auction.type';
import { MongoEntity } from '@/types/common.type';
import { PLATE_AUCTION_DEFAULTS } from '../constants/plate-auction.constants';

export type AuctionRow = MongoEntity<PlateAuction>;

export type NewAuction = Pick<
  PlateAuction,
  | 'plateKey'
  | 'country'
  | 'code'
  | 'number'
  | 'display'
  | 'kind'
  | 'batchId'
  | 'startsAt'
  | 'endsAt'
  | 'vipUntil'
  | 'minBid'
  | 'bidIncrement'
  | 'antiSnipeExtensionMs'
  | 'createdBy'
>;

const OPEN = [PlateAuctionStatus.SCHEDULED, PlateAuctionStatus.LIVE];

@Injectable()
export class PlateAuctionRepository {
  constructor(
    @InjectModel(PlateAuction.name)
    private readonly auctionModel: Model<PlateAuctionDocument>,
  ) {}

  async create(row: NewAuction, now: Date): Promise<AuctionRow> {
    const doc = await this.auctionModel.create({
      ...row,
      currency: PLATE_AUCTION_DEFAULTS.currency,
      status:
        row.startsAt <= now
          ? PlateAuctionStatus.LIVE
          : PlateAuctionStatus.SCHEDULED,
    });
    return doc.toObject();
  }

  async findById(id: string): Promise<AuctionRow> {
    const doc = Types.ObjectId.isValid(id)
      ? await this.auctionModel.findById(id).lean<AuctionRow>()
      : null;
    if (!doc) throw new NotFoundException('Plate auction not found!');
    return doc;
  }

  findByIds(ids: Types.ObjectId[]): Promise<AuctionRow[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return this.auctionModel
      .find({ _id: { $in: ids } })
      .lean<AuctionRow[]>()
      .exec();
  }

  /** STO-24: live auctions (ending soonest first), then upcoming ones. */
  findOpen(limit = 100): Promise<AuctionRow[]> {
    return this.auctionModel
      .find({ status: { $in: OPEN } })
      .sort({ status: 1, endsAt: 1, startsAt: 1 })
      .limit(limit)
      .lean<AuctionRow[]>()
      .exec();
  }

  findOpenByKeys(keys: string[]): Promise<AuctionRow[]> {
    if (keys.length === 0) return Promise.resolve([]);
    return this.auctionModel
      .find({ plateKey: { $in: keys }, status: { $in: OPEN } })
      .lean<AuctionRow[]>()
      .exec();
  }

  /** Admin list (ADM board, newest first). */
  list(
    status: PlateAuctionStatus | null,
    limit: number,
  ): Promise<AuctionRow[]> {
    return this.auctionModel
      .find(status ? { status } : {})
      .sort({ startsAt: -1 })
      .limit(limit)
      .lean<AuctionRow[]>()
      .exec();
  }

  findScheduledToOpen(asOf: Date): Promise<AuctionRow[]> {
    return this.auctionModel
      .find({ status: PlateAuctionStatus.SCHEDULED, startsAt: { $lte: asOf } })
      .lean<AuctionRow[]>()
      .exec();
  }

  findLiveToClose(asOf: Date): Promise<AuctionRow[]> {
    return this.auctionModel
      .find({
        status: PlateAuctionStatus.LIVE,
        endsAt: { $lte: asOf },
        // $not/$gte also matches docs created before closeAttempts existed.
        closeAttempts: {
          $not: { $gte: PLATE_AUCTION_DEFAULTS.maxCloseAttempts },
        },
      })
      .lean<AuctionRow[]>()
      .exec();
  }

  markLive(id: string): Promise<AuctionRow | null> {
    return this.auctionModel
      .findOneAndUpdate(
        { _id: id, status: PlateAuctionStatus.SCHEDULED },
        { $set: { status: PlateAuctionStatus.LIVE } },
        { returnDocument: 'after' },
      )
      .lean<AuctionRow>()
      .exec();
  }

  /** Writes the standing after a bid (caller holds the auction lock). */
  applyStanding(
    id: string,
    now: Date,
    s: { price: number; leaderId: string | null; endsAt: Date | null },
  ): Promise<AuctionRow | null> {
    return this.auctionModel
      .findOneAndUpdate(
        { _id: id, status: PlateAuctionStatus.LIVE, endsAt: { $gt: now } },
        {
          $set: {
            currentHighestBid: s.price,
            currentHighestBidderId: s.leaderId
              ? new Types.ObjectId(s.leaderId)
              : null,
            ...(s.endsAt ? { endsAt: s.endsAt } : {}),
          },
          $inc: { bidCount: 1 },
        },
        { returnDocument: 'after' },
      )
      .lean<AuctionRow>()
      .exec();
  }

  /** #31 lead cap: live 2-digit auctions this Captain leads (other than one). */
  countTwoDigitLeads(userId: string, exceptId: string): Promise<number> {
    return this.auctionModel
      .countDocuments({
        status: PlateAuctionStatus.LIVE,
        kind: PlateAuctionKind.TWO_DIGIT,
        currentHighestBidderId: new Types.ObjectId(userId),
        _id: { $ne: new Types.ObjectId(exceptId) },
      })
      .exec();
  }

  /** #31: 2-digit auctions per country starting in [from, to), cancelled excluded. */
  countTwoDigitIn(country: string, from: Date, to: Date): Promise<number> {
    return this.auctionModel
      .countDocuments({
        kind: PlateAuctionKind.TWO_DIGIT,
        country,
        status: { $ne: PlateAuctionStatus.CANCELLED },
        startsAt: { $gte: from, $lt: to },
      })
      .exec();
  }

  async addReminder(id: string, userId: string): Promise<boolean> {
    const res = await this.auctionModel.updateOne(
      { _id: id, status: PlateAuctionStatus.SCHEDULED },
      { $addToSet: { reminders: new Types.ObjectId(userId) } },
    );
    return res.matchedCount > 0;
  }

  recordCloseFailure(id: string, message: string): Promise<AuctionRow | null> {
    return this.auctionModel
      .findOneAndUpdate(
        { _id: id, status: PlateAuctionStatus.LIVE },
        {
          $inc: { closeAttempts: 1 },
          $set: { lastCloseError: message.slice(0, 500) },
        },
        { returnDocument: 'after' },
      )
      .lean<AuctionRow>()
      .exec();
  }

  /** SCHEDULED/LIVE → CANCELLED (admin cancel); null when already ended. */
  cancelAuction(id: string): Promise<AuctionRow | null> {
    return this.auctionModel
      .findOneAndUpdate(
        { _id: id, status: { $in: OPEN } },
        {
          $set: {
            status: PlateAuctionStatus.CANCELLED,
            closeReason: PlateAuctionCloseReason.CANCELLED,
          },
        },
        { returnDocument: 'after' },
      )
      .lean<AuctionRow>()
      .exec();
  }

  closeAuction(
    id: string,
    params: {
      winnerUserId: string | null;
      finalPrice: number | null;
      reserveMet: boolean;
      closeReason: PlateAuctionCloseReason;
    },
  ): Promise<AuctionRow | null> {
    return this.auctionModel
      .findOneAndUpdate(
        { _id: id, status: PlateAuctionStatus.LIVE },
        {
          $set: {
            status: PlateAuctionStatus.CLOSED,
            winnerUserId: params.winnerUserId
              ? new Types.ObjectId(params.winnerUserId)
              : null,
            finalPrice: params.finalPrice,
            reserveMet: params.reserveMet,
            closeReason: params.closeReason,
          },
        },
        { returnDocument: 'after' },
      )
      .lean<AuctionRow>()
      .exec();
  }
}
