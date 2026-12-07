import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  SupportTicket,
  SupportTicketDocument,
  TicketMessage,
} from '../schemas/support-ticket.schema';
import {
  SupportAttachment,
  SupportAttachmentDocument,
} from '../schemas/support-attachment.schema';
import {
  SupportCounter,
  SupportCounterDocument,
} from '../schemas/support-counter.schema';
import {
  AttachmentKind,
  TicketCategory,
  TicketSource,
  TicketStatus,
} from '../types/support.types';

/** First number handed out per counter (board samples SX-10483, SX-BAN-30917). */
const COUNTER_START: Record<'ticket' | 'appeal', number> = {
  ticket: 10000,
  appeal: 30000,
};

export function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: number }).code === 11000
  );
}

export type NewTicket = Omit<
  SupportTicket,
  'status' | 'messages' | 'decision' | 'createdAt' | 'updatedAt'
> & { messages: TicketMessage[] };

@Injectable()
export class SupportRepository {
  constructor(
    @InjectModel(SupportTicket.name)
    private readonly tickets: Model<SupportTicketDocument>,
    @InjectModel(SupportAttachment.name)
    private readonly attachments: Model<SupportAttachmentDocument>,
    @InjectModel(SupportCounter.name)
    private readonly counters: Model<SupportCounterDocument>,
  ) {}

  /** Next number on `counter`, atomically. */
  async nextNumber(counter: 'ticket' | 'appeal'): Promise<number> {
    const row = await this.counters
      .findOneAndUpdate(
        { _id: counter },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' },
      )
      .lean()
      .orFail();
    return COUNTER_START[counter] + row.seq;
  }

  async createTicket(ticket: NewTicket): Promise<MongoEntity<SupportTicket>> {
    const doc = await this.tickets.create(ticket);
    return doc.toObject();
  }

  async saveAttachment(args: {
    ticketId: Types.ObjectId;
    userId: Types.ObjectId;
    kind: AttachmentKind;
    mime: string;
    data: Buffer;
  }): Promise<void> {
    await this.attachments.create({ ...args, bytes: args.data.length });
  }

  async findByNo(ticketNo: string): Promise<MongoEntity<SupportTicket> | null> {
    return this.tickets.findOne({ ticketNo }).lean();
  }

  async findOwned(
    userId: string,
    ticketNo: string,
  ): Promise<MongoEntity<SupportTicket> | null> {
    return this.tickets
      .findOne({ ticketNo, userId: new Types.ObjectId(userId) })
      .lean();
  }

  async findAppealOf(
    suspensionId: Types.ObjectId,
  ): Promise<MongoEntity<SupportTicket> | null> {
    return this.tickets
      .findOne({ suspensionId, source: TicketSource.APPEAL })
      .lean();
  }

  /** The latest SET-18c Report a problem ticket on a suspension (rules 18–19). */
  async latestSuspendedReport(
    suspensionId: Types.ObjectId,
  ): Promise<MongoEntity<SupportTicket> | null> {
    return this.tickets
      .findOne({ suspensionId, source: TicketSource.REPORT_SUSPENDED })
      .sort({ createdAt: -1, _id: -1 })
      .lean();
  }

  async listOwned(
    userId: string,
    limit: number,
  ): Promise<MongoEntity<SupportTicket>[]> {
    return this.tickets
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .lean();
  }

  /** ADM-21a / ADM-20: oldest due first. */
  async list(args: {
    status?: TicketStatus;
    category?: TicketCategory;
    appeals: boolean | null;
    skip: number;
    limit: number;
  }): Promise<{ rows: MongoEntity<SupportTicket>[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (args.status) filter.status = args.status;
    if (args.category) filter.category = args.category;
    if (args.appeals === true) filter.source = TicketSource.APPEAL;
    if (args.appeals === false) filter.source = { $ne: TicketSource.APPEAL };
    if (args.appeals === true) {
      // ADM-20 lists an appeal only with its suspension, so `total` counts
      // the same rows (an appeal whose suspension is gone is left out).
      const [out] = await this.tickets.aggregate<{
        rows: MongoEntity<SupportTicket>[];
        total: { n: number }[];
      }>([
        { $match: filter },
        {
          $lookup: {
            from: 'suspensions',
            localField: 'suspensionId',
            foreignField: '_id',
            as: '_suspension',
          },
        },
        { $match: { '_suspension.0': { $exists: true } } },
        { $project: { _suspension: 0 } },
        {
          $facet: {
            rows: [
              { $sort: { dueAt: 1, _id: 1 } },
              { $skip: args.skip },
              { $limit: args.limit },
            ],
            total: [{ $count: 'n' }],
          },
        },
      ]);
      return { rows: out?.rows ?? [], total: out?.total[0]?.n ?? 0 };
    }
    const [rows, total] = await Promise.all([
      this.tickets
        .find(filter)
        .sort({ dueAt: 1, _id: 1 })
        .skip(args.skip)
        .limit(args.limit)
        .lean(),
      this.tickets.countDocuments(filter),
    ]);
    return { rows, total };
  }

  /** ADM-21a KPI tiles. */
  async kpis(now: Date): Promise<{
    open: number;
    over_sla: number;
    in_review: number;
    resolved: number;
  }> {
    const [open, overSla, inReview, resolved] = await Promise.all([
      this.tickets.countDocuments({ status: TicketStatus.OPEN }),
      this.tickets.countDocuments({
        status: { $ne: TicketStatus.RESOLVED },
        dueAt: { $lt: now },
      }),
      this.tickets.countDocuments({ status: TicketStatus.IN_REVIEW }),
      this.tickets.countDocuments({ status: TicketStatus.RESOLVED }),
    ]);
    return { open, over_sla: overSla, in_review: inReview, resolved };
  }

  /** Adds a support line and moves the status; null when already resolved. */
  async addReply(args: {
    ticketNo: string;
    message: TicketMessage;
    status: TicketStatus;
    decision?: string | null;
  }): Promise<MongoEntity<SupportTicket> | null> {
    const set: Record<string, unknown> = { status: args.status };
    if (args.decision !== undefined) set.decision = args.decision;
    return this.tickets
      .findOneAndUpdate(
        { ticketNo: args.ticketNo, status: { $ne: TicketStatus.RESOLVED } },
        { $push: { messages: args.message }, $set: set },
        { returnDocument: 'after' },
      )
      .lean();
  }

  async attachmentMeta(
    ticketId: Types.ObjectId,
  ): Promise<{ kind: AttachmentKind; mime: string; bytes: number }[]> {
    return this.attachments
      .find({ ticketId }, { kind: 1, mime: 1, bytes: 1, _id: 0 })
      .sort({ kind: 1 })
      .lean();
  }

  async attachment(
    ticketId: Types.ObjectId,
    kind: AttachmentKind,
  ): Promise<{ mime: string; data: Buffer } | null> {
    const row = await this.attachments.findOne({ ticketId, kind }).lean();
    if (!row) return null;
    // lean() returns the stored BSON Binary, not a Buffer.
    const raw = row.data as Buffer | { value(): Uint8Array };
    const data = Buffer.isBuffer(raw) ? raw : Buffer.from(raw.value());
    return { mime: row.mime, data };
  }
}
