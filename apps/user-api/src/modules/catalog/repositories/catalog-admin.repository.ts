import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  CatalogItemRow,
  type CatalogItemRowDocument,
  CatalogPriceChange,
  type CatalogPriceChangeDocument,
  CatalogPriceChangeStatus,
} from '../schemas/catalog-item-row.schema';

export const CATALOG_STALE = 'CATALOG_STALE';

export type CatalogItemRowLean = CatalogItemRow & { _id: Types.ObjectId };
export type CatalogPriceChangeLean = CatalogPriceChange & {
  _id: Types.ObjectId;
};

const oid = (id: string | null | undefined): Types.ObjectId | null =>
  id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;

function isDuplicate(err: unknown): boolean {
  return (err as { code?: number })?.code === 11000;
}

/** M26c · `catalog_items` + `catalog_price_changes` (only this repository touches them). */
@Injectable()
export class CatalogAdminRepository {
  constructor(
    @InjectModel(CatalogItemRow.name)
    private readonly rows: Model<CatalogItemRowDocument>,
    @InjectModel(CatalogPriceChange.name)
    private readonly changes: Model<CatalogPriceChangeDocument>,
  ) {}

  async allRows(): Promise<CatalogItemRowLean[]> {
    return await this.rows.find({}).sort({ createdAt: 1, _id: 1 }).lean();
  }

  async row(code: string): Promise<CatalogItemRowLean | null> {
    return await this.rows.findOne({ code }).lean();
  }

  /**
   * Writes an item's row if it is still at `rev` (0 = no row yet). Another
   * admin's write in between → 409 CATALOG_STALE (re-read and retry).
   */
  async writeRow(
    code: string,
    rev: number,
    set: Partial<
      Pick<CatalogItemRow, 'fields' | 'lifecycle' | 'releaseAt' | 'created'>
    >,
    actorId: string | null,
  ): Promise<CatalogItemRowLean> {
    // Defaults spelled out (no mongoose defaults on upsert: `rev` is $inc'd).
    const onInsert: Record<string, unknown> = {
      createdBy: oid(actorId),
      created: false,
      fields: {},
      lifecycle: null,
      releaseAt: null,
    };
    for (const key of Object.keys(set)) delete onInsert[key];
    const update = {
      $set: { ...set, updatedBy: oid(actorId) },
      $inc: { rev: 1 },
      $setOnInsert: onInsert,
    };
    try {
      const doc = await this.rows
        .findOneAndUpdate({ code, rev }, update, {
          upsert: rev === 0,
          returnDocument: 'after',
          setDefaultsOnInsert: false,
        })
        .lean();
      if (doc) return doc;
    } catch (err) {
      if (!isDuplicate(err)) throw err;
    }
    throw new ConflictException({
      code: CATALOG_STALE,
      message: `${code} was changed by someone else: reload and try again`,
    });
  }

  /** A new item's row; refuses an id that already has one (never reused). */
  async insertCreated(
    code: string,
    fields: Record<string, unknown>,
    lifecycle: string,
    releaseAt: Date | null,
    actorId: string | null,
  ): Promise<CatalogItemRowLean> {
    try {
      const doc = await this.rows.create({
        code,
        created: true,
        fields,
        lifecycle,
        releaseAt,
        rev: 1,
        createdBy: oid(actorId),
        updatedBy: oid(actorId),
      });
      return doc.toObject();
    } catch (err) {
      if (!isDuplicate(err)) throw err;
      throw new ConflictException({
        code: 'CATALOG_ID_TAKEN',
        message: `${code} already exists (IDs are never reused)`,
      });
    }
  }

  async createChange(
    row: Pick<CatalogPriceChange, 'code' | 'from' | 'to' | 'reason'> & {
      requestedBy: string | null;
      requestedRole: number | null;
    },
  ): Promise<CatalogPriceChangeLean> {
    const doc = await this.changes.create({
      ...row,
      requestedBy: oid(row.requestedBy),
      status: CatalogPriceChangeStatus.WAITING,
    });
    return doc.toObject();
  }

  async change(id: string): Promise<CatalogPriceChangeLean | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return await this.changes.findById(id).lean();
  }

  async listChanges(
    filter: { status?: CatalogPriceChangeStatus[]; code?: string },
    page: { limit: number; skip: number },
  ): Promise<{ rows: CatalogPriceChangeLean[]; total: number }> {
    const q: Record<string, unknown> = {};
    if (filter.status?.length) q.status = { $in: filter.status };
    if (filter.code) q.code = filter.code;
    const [rows, total] = await Promise.all([
      this.changes
        .find(q)
        .sort({ createdAt: -1, _id: -1 })
        .skip(page.skip)
        .limit(page.limit)
        .lean(),
      this.changes.countDocuments(q),
    ]);
    return { rows: rows, total };
  }

  /** Open (waiting / approved, not applied) requests per item id. */
  async openChanges(codes?: string[]): Promise<CatalogPriceChangeLean[]> {
    const q: Record<string, unknown> = {
      status: {
        $in: [
          CatalogPriceChangeStatus.WAITING,
          CatalogPriceChangeStatus.APPROVED,
        ],
      },
    };
    if (codes) q.code = { $in: codes };
    return await this.changes.find(q).sort({ createdAt: -1 }).lean();
  }

  /** A newer request replaces the item's earlier ones still waiting / approved. */
  async supersedeOpen(code: string, exceptId: Types.ObjectId): Promise<number> {
    const res = await this.changes.updateMany(
      {
        code,
        _id: { $ne: exceptId },
        status: {
          $in: [
            CatalogPriceChangeStatus.WAITING,
            CatalogPriceChangeStatus.APPROVED,
          ],
        },
      },
      { $set: { status: CatalogPriceChangeStatus.SUPERSEDED } },
    );
    return res.modifiedCount;
  }

  /** Moves a request from one status to another once (null when it had moved already). */
  async transition(
    id: Types.ObjectId,
    from: CatalogPriceChangeStatus,
    set: Partial<CatalogPriceChange>,
  ): Promise<CatalogPriceChangeLean | null> {
    return await this.changes
      .findOneAndUpdate(
        { _id: id, status: from },
        { $set: set },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /** Approved changes whose deal has ended. */
  async dueApproved(now: Date): Promise<CatalogPriceChangeLean[]> {
    return await this.changes
      .find({
        status: CatalogPriceChangeStatus.APPROVED,
        effectiveAt: { $lte: now },
      })
      .sort({ effectiveAt: 1 })
      .limit(50)
      .lean();
  }
}
