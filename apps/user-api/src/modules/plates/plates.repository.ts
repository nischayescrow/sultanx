import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import {
  Plate,
  PlateDrop,
  PlateSegmentRow,
  type DropPlate,
} from './schemas/plate.schema';

/** Registry plate numbers start here, well above any catalog asset id. */
export const PLATE_NO_BASE = 1_000_000;

export type PlateRow = Plate & { _id: Types.ObjectId };
export type DropRow = PlateDrop & { _id: Types.ObjectId };

@Injectable()
export class PlatesRepository {
  constructor(
    @InjectModel(Plate.name) private readonly plates: Model<Plate>,
    @InjectModel(PlateSegmentRow.name)
    private readonly segments: Model<PlateSegmentRow>,
    @InjectModel(PlateDrop.name) private readonly drops: Model<PlateDrop>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  // ------------------------------------------------------------ registry

  /** Next inventory asset id for a registry plate (atomic counter). */
  async nextPlateNo(session: ClientSession | null): Promise<number> {
    const res = await this.connection
      .collection<{ _id: string; seq: number }>('plate_counters')
      .findOneAndUpdate(
        { _id: 'plateNo' },
        { $inc: { seq: 1 } },
        {
          upsert: true,
          returnDocument: 'after',
          session: session ?? undefined,
        },
      );
    return PLATE_NO_BASE + (res?.seq ?? 1);
  }

  async insertPlate(
    row: Omit<Plate, 'createdAt' | 'updatedAt'>,
    session: ClientSession | null,
  ): Promise<PlateRow> {
    const [doc] = await this.plates.create([row], {
      session: session ?? undefined,
    });
    return doc.toObject();
  }

  /** Unique plates (not Edition copies) for these keys. */
  async findOwnedKeys(keys: string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    const rows = await this.plates
      .find({ key: { $in: keys }, edition: null }, { key: 1 })
      .lean();
    return new Set(rows.map((r) => r.key));
  }

  findUnique(key: string): Promise<PlateRow | null> {
    return this.plates.findOne({ key, edition: null }).lean<PlateRow>().exec();
  }

  findByOrderKey(userId: string, orderKey: string): Promise<PlateRow | null> {
    if (!orderKey) return Promise.resolve(null);
    return this.plates
      .findOne({ ownerId: new Types.ObjectId(userId), orderKey })
      .lean<PlateRow>()
      .exec();
  }

  findOwnerCopy(key: string, userId: string): Promise<PlateRow | null> {
    return this.plates
      .findOne({ key, ownerId: new Types.ObjectId(userId) })
      .lean<PlateRow>()
      .exec();
  }

  findByOwner(userId: string): Promise<PlateRow[]> {
    return this.plates
      .find({ ownerId: new Types.ObjectId(userId) })
      .sort({ acquiredAt: -1 })
      .lean<PlateRow[]>()
      .exec();
  }

  /** Holders wall (#18): every owned Crown plate, newest first. */
  findCrownHolders(
    country: string | null,
    skip: number,
    limit: number,
  ): Promise<PlateRow[]> {
    return this.plates
      .find({ segment: 'crown', ...(country ? { country } : {}) })
      .sort({ acquiredAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean<PlateRow[]>()
      .exec();
  }

  countCrownHolders(country: string | null): Promise<number> {
    return this.plates
      .countDocuments({ segment: 'crown', ...(country ? { country } : {}) })
      .exec();
  }

  /** Account deletion: the plate stays retired (one owner forever). */
  async retireOwner(userId: string): Promise<number> {
    const res = await this.plates.updateMany(
      { ownerId: new Types.ObjectId(userId) },
      { $set: { ownerId: null } },
    );
    return res.modifiedCount;
  }

  /**
   * Drop Day feed (round 2): the latest Edition copies sold in a drop, newest
   * first. Rows of deleted accounts (no owner) are left out.
   */
  recentDropBuys(dropId: string, limit: number): Promise<PlateRow[]> {
    return this.plates
      .find({ dropId, ownerId: { $type: 'objectId' } })
      .sort({ acquiredAt: -1 })
      .limit(limit)
      .lean<PlateRow[]>()
      .exec();
  }

  /** Captain Usernames (stored in `users.firstName`) for the Holders wall and the ticker. */
  async names(ids: Types.ObjectId[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.connection
      .collection('users')
      .find({ _id: { $in: ids } }, { projection: { firstName: 1 } })
      .toArray();
    return new Map(rows.map((r) => [String(r._id), String(r.firstName ?? '')]));
  }

  // ------------------------------------------------------------ segments

  async segmentsFor(keys: string[]): Promise<Map<string, PlateSegmentRow>> {
    if (keys.length === 0) return new Map();
    const rows = await this.segments.find({ key: { $in: keys } }).lean();
    return new Map(rows.map((r) => [r.key, r as PlateSegmentRow]));
  }

  async setSegment(
    key: string,
    segment: PlateSegmentRow['segment'],
    dropId: string | null,
    setBy: string | null,
  ): Promise<void> {
    await this.segments.updateOne(
      { key },
      { $set: { segment, dropId, setBy } },
      { upsert: true },
    );
  }

  async clearSegment(key: string): Promise<void> {
    await this.segments.deleteOne({ key });
  }

  // --------------------------------------------------------------- drops

  async insertDrop(row: Omit<PlateDrop, 'createdAt' | 'updatedAt'>) {
    const doc = await this.drops.create(row);
    return doc.toObject() as DropRow;
  }

  findDrop(id: string): Promise<DropRow | null> {
    if (!Types.ObjectId.isValid(id)) return Promise.resolve(null);
    return this.drops.findById(id).lean<DropRow>().exec();
  }

  /** Drops still open or upcoming at `now` (not cancelled). */
  findCurrentDrops(now: Date): Promise<DropRow[]> {
    return this.drops
      .find({ cancelled: false, endsAt: { $gt: now } })
      .sort({ startsAt: 1 })
      .limit(5)
      .lean<DropRow[]>()
      .exec();
  }

  listDrops(limit: number): Promise<DropRow[]> {
    return this.drops
      .find({})
      .sort({ startsAt: -1 })
      .limit(limit)
      .lean<DropRow[]>()
      .exec();
  }

  /** Any earlier drop (cancelled ones excluded) that listed one of these keys. */
  async droppedBefore(keys: string[]): Promise<string[]> {
    const rows = await this.drops
      .find(
        { cancelled: false, 'plates.key': { $in: keys } },
        { 'plates.key': 1 },
      )
      .lean();
    const hit = new Set<string>();
    for (const d of rows)
      for (const p of d.plates) if (keys.includes(p.key)) hit.add(p.key);
    return [...hit];
  }

  async overlappingDrop(startsAt: Date, endsAt: Date): Promise<DropRow | null> {
    return this.drops
      .findOne({
        cancelled: false,
        startsAt: { $lt: endsAt },
        endsAt: { $gt: startsAt },
      })
      .lean<DropRow>()
      .exec();
  }

  async cancelDrop(id: string, now: Date): Promise<DropRow | null> {
    return this.drops
      .findOneAndUpdate(
        { _id: id, cancelled: false, startsAt: { $gt: now } },
        { $set: { cancelled: true } },
        { returnDocument: 'after' },
      )
      .lean<DropRow>()
      .exec();
  }

  /**
   * Takes the next copy of a drop plate inside one ladder step: `sold` must
   * still be in [stepStart, stepEnd), so the price the buyer saw holds.
   * Returns the copy number, or null when the step moved on / sold out.
   */
  async takeCopy(
    dropId: string,
    key: string,
    stepStart: number,
    stepEnd: number,
    session: ClientSession | null,
  ): Promise<number | null> {
    const doc = await this.drops
      .findOneAndUpdate(
        {
          _id: dropId,
          plates: {
            $elemMatch: { key, sold: { $gte: stepStart, $lt: stepEnd } },
          },
        },
        { $inc: { 'plates.$.sold': 1 } },
        { returnDocument: 'after', session: session ?? undefined },
      )
      .lean<DropRow>()
      .exec();
    const plate = doc?.plates.find((p: DropPlate) => p.key === key);
    return plate ? plate.sold : null;
  }

  exportRows(userId: string): Promise<PlateRow[]> {
    return this.findByOwner(userId);
  }
}
