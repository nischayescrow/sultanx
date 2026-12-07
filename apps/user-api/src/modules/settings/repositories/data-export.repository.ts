import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { DataExport, DataExportDocument } from '../schemas/data-export.schema';

export type DataExportRow = MongoEntity<DataExport>;

@Injectable()
export class DataExportRepository {
  constructor(
    @InjectModel(DataExport.name)
    private readonly model: Model<DataExportDocument>,
  ) {}

  /** Inserts a pending request; null when the Captain already has an open one. */
  async createPending(
    userId: string,
    now: Date,
  ): Promise<DataExportRow | null> {
    try {
      const doc = await this.model.create({
        userId: new Types.ObjectId(userId),
        status: 'pending',
        open: true,
        requestedAt: now,
      });
      return doc.toObject();
    } catch (err) {
      if ((err as { code?: number })?.code === 11000) return null;
      throw err;
    }
  }

  findOpen(userId: string): Promise<DataExportRow | null> {
    return this.model
      .findOne({ userId: new Types.ObjectId(userId), open: true })
      .lean<DataExportRow>();
  }

  /** Newest request, hiding rows whose file has expired. */
  findLatest(userId: string, now: Date): Promise<DataExportRow | null> {
    return this.model
      .findOne({
        userId: new Types.ObjectId(userId),
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      })
      .sort({ requestedAt: -1 })
      .lean<DataExportRow>();
  }

  findOwnedWithFile(
    userId: string,
    id: string,
    now: Date,
  ): Promise<DataExportRow | null> {
    return this.model
      .findOne({
        _id: new Types.ObjectId(id),
        userId: new Types.ObjectId(userId),
        $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
      })
      .select('+file')
      .lean<DataExportRow>();
  }

  /** Claims the oldest pending request, or a building one whose claim went stale. */
  claimNext(now: Date, staleBefore: Date): Promise<DataExportRow | null> {
    return this.model
      .findOneAndUpdate(
        {
          $or: [
            { status: 'pending' },
            { status: 'building', claimedAt: { $lt: staleBefore } },
          ],
        },
        { $set: { status: 'building', claimedAt: now }, $inc: { attempts: 1 } },
        { sort: { requestedAt: 1 }, returnDocument: 'after' },
      )
      .lean<DataExportRow>();
  }

  async markReady(
    id: Types.ObjectId,
    claimedAt: Date,
    file: Buffer,
    readyAt: Date,
    expiresAt: Date,
  ): Promise<boolean> {
    const res = await this.model.updateOne(
      { _id: id, status: 'building', claimedAt },
      {
        $set: {
          status: 'ready',
          file,
          bytes: file.length,
          readyAt,
          expiresAt,
          error: null,
        },
        $unset: { open: 1 },
      },
    );
    return res.modifiedCount === 1;
  }

  async markFailed(
    id: Types.ObjectId,
    claimedAt: Date,
    error: string,
  ): Promise<void> {
    await this.model.updateOne(
      { _id: id, status: 'building', claimedAt },
      { $set: { status: 'failed', error }, $unset: { open: 1 } },
    );
  }

  /** Back to pending for another attempt (the claim is released). */
  async release(
    id: Types.ObjectId,
    claimedAt: Date,
    error: string,
  ): Promise<void> {
    await this.model.updateOne(
      { _id: id, status: 'building', claimedAt },
      { $set: { status: 'pending', claimedAt: null, error } },
    );
  }

  findUnnotified(limit: number): Promise<DataExportRow[]> {
    return this.model
      .find({ status: 'ready', notifiedAt: null })
      .sort({ readyAt: 1 })
      .limit(limit)
      .lean<DataExportRow[]>();
  }

  async markNotified(id: Types.ObjectId, at: Date): Promise<void> {
    await this.model.updateOne({ _id: id }, { $set: { notifiedAt: at } });
  }

  /** Account purge hook. */
  async deleteByUserId(userId: string): Promise<number> {
    const res = await this.model.deleteMany({
      userId: new Types.ObjectId(userId),
    });
    return res.deletedCount;
  }
}
