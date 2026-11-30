import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types, UpdateQuery } from 'mongoose';
import { CreatePlayerInventoryDto } from '../dto/create-player-inventory.dto';
import {
  PlayerInventory,
  PlayerInventoryDocument,
} from '../schema/player-inventory.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';
import {
  NO_STICKERS_FILTER,
  starterStickerFields,
  starterStickerGrants,
} from '../starter-loadout';

function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

@Injectable()
export class PlayerInventoryRepository {
  private readonly logger = new Logger(PlayerInventoryRepository.name);

  constructor(
    @InjectModel(PlayerInventory.name)
    private playerInventoryModel: Model<PlayerInventoryDocument>,
  ) {}

  /** Persists a new player inventory document. */
  async create(
    data: CreatePlayerInventoryDto,
  ): Promise<PlayerInventoryDocument> {
    const playerInventory = new this.playerInventoryModel(data);
    try {
      return await playerInventory.save();
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        throw new ConflictException('Player already has inventory!');
      }
      throw error;
    }
  }

  /** Loads inventory by Mongo document id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerInventory>> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Player inventory id is invalid: "${id}"`);
      throw new NotFoundException('Player inventory not found!');
    }

    const query = this.playerInventoryModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      this.logger.warn(`Player inventory not found for id=${id}`);
      throw new NotFoundException('Player inventory not found!');
    }

    return findDoc;
  }

  /** Loads the single inventory row for a user id. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerInventory>> {
    if (!userId || !Types.ObjectId.isValid(userId)) {
      this.logger.warn(`Player inventory userId is invalid: "${userId}"`);
      throw new NotFoundException('Player inventory not found!');
    }

    const query = this.playerInventoryModel.findOne({
      userId,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      this.logger.warn(`Player inventory not found for userId=${userId}`);
      throw new NotFoundException('Player inventory not found!');
    }

    return findDoc;
  }

  /** Bulk fetch for friend lists and batch equip snapshots. */
  async findByUserIds(
    userIds: string[],
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerInventory>[]> {
    if (userIds.length === 0) return [];

    const objectIds = [
      ...new Set(userIds.filter((id) => Types.ObjectId.isValid(id))),
    ].map((id) => new Types.ObjectId(id));

    if (!objectIds.length) return [];

    const query = this.playerInventoryModel.find({
      userId: { $in: objectIds },
    });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Applies Mongo updates (supports dot paths for slot equips). */
  async update(
    id: string,
    data: UpdateQuery<PlayerInventoryDocument>,
  ): Promise<PlayerInventoryDocument> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Player inventory id is invalid on update: "${id}"`);
      throw new NotFoundException('Player inventory not found!');
    }

    const updated = await this.playerInventoryModel.findByIdAndUpdate(
      id,
      data,
      {
        returnDocument: 'after',
        runValidators: true,
      },
    );

    if (!updated) {
      this.logger.warn(`Player inventory not found while updating id=${id}`);
      throw new NotFoundException('Player inventory not found!');
    }

    return updated;
  }

  /**
   * Starter Stickers for one account that owns none yet (MF13). Idempotent:
   * true only when this call wrote the grant.
   */
  async grantStarterStickers(userId: string): Promise<boolean> {
    if (!userId || !Types.ObjectId.isValid(userId)) return false;
    const res = await this.playerInventoryModel.updateOne(
      { userId: new Types.ObjectId(userId), ...NO_STICKERS_FILTER },
      {
        $set: {
          ...starterStickerFields(),
          stickerGrants: starterStickerGrants(new Date()),
        },
      },
    );
    return res.modifiedCount > 0;
  }

  /**
   * Adds stickers by STK code (idempotent per code) with their source + date.
   * Returns the updated document, or null when nothing was new.
   */
  async grantStickers(
    userId: string,
    stickers: { code: string; source: string }[],
    at: Date,
  ) {
    if (!userId || !Types.ObjectId.isValid(userId) || !stickers.length) {
      return null;
    }
    const filter = { userId: new Types.ObjectId(userId) };
    const doc = await this.playerInventoryModel
      .findOne(filter, { stickerCodes: 1 })
      .lean();
    if (!doc) return null;
    const owned = new Set(doc.stickerCodes ?? []);
    const fresh = stickers.filter(
      (s, i, all) =>
        !owned.has(s.code) && all.findIndex((x) => x.code === s.code) === i,
    );
    if (!fresh.length) return null;
    return await this.playerInventoryModel
      .findOneAndUpdate(
        { ...filter, stickerCodes: { $nin: fresh.map((s) => s.code) } },
        {
          $addToSet: { stickerCodes: { $each: fresh.map((s) => s.code) } },
          $push: {
            stickerGrants: {
              $each: fresh.map((s) => ({ ...s, acquiredAt: at })),
            },
          },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /**
   * Sets an owned plate's country and who set it (only the default plate may
   * change; the service enforces it). Returns the updated document or null.
   */
  async setPlateCountry(
    userId: string,
    assetId: number,
    country: string,
    from: string,
  ) {
    if (!userId || !Types.ObjectId.isValid(userId)) return null;
    return await this.playerInventoryModel
      .findOneAndUpdate(
        {
          userId: new Types.ObjectId(userId),
          'ownPlateNumbers.assetId': assetId,
        },
        {
          $set: {
            'ownPlateNumbers.$.country': country,
            'ownPlateNumbers.$.countryFrom': from,
          },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /**
   * Device-region country for a plate, only while its country is unset or a
   * default (`default` / `migration`): a region or Captain choice stays.
   * Returns the updated document, or null when nothing changed.
   */
  async setPlateCountryFromRegion(
    userId: string,
    assetId: number,
    country: string,
    replaceable: readonly string[],
    from: string,
  ) {
    if (!userId || !Types.ObjectId.isValid(userId)) return null;
    const settable = {
      assetId,
      $or: [{ country: null }, { countryFrom: { $in: [...replaceable] } }],
    };
    return await this.playerInventoryModel
      .findOneAndUpdate(
        {
          userId: new Types.ObjectId(userId),
          ownPlateNumbers: { $elemMatch: settable },
        },
        {
          // The positional $ = the plate matched by $elemMatch above.
          $set: {
            'ownPlateNumbers.$.country': country,
            'ownPlateNumbers.$.countryFrom': from,
          },
        },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /** The 5 in-match sticker slots in order (INV-04; M16). */
  async setStickerSlots(userId: string, slots: (string | null)[]) {
    if (!userId || !Types.ObjectId.isValid(userId)) return null;
    return await this.playerInventoryModel
      .findOneAndUpdate(
        { userId: new Types.ObjectId(userId) },
        { $set: { stickerSlots: slots } },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /** Global identity slots + the VIP revert record in one write (M16). */
  async setIdentity(userId: string, set: Record<string, unknown>) {
    if (!userId || !Types.ObjectId.isValid(userId)) return null;
    return await this.playerInventoryModel
      .findOneAndUpdate(
        { userId: new Types.ObjectId(userId) },
        { $set: set },
        { returnDocument: 'after' },
      )
      .lean();
  }

  /** Deletes all inventory documents for a user. */
  async deleteByUserId(userId: string) {
    return await this.playerInventoryModel.deleteMany({
      userId,
    });
  }

  /**
   * M17 purchase grant (inside the purchase transaction): the owned lists of
   * the user's inventory on `session`, or null without an inventory.
   */
  async ownedSnapshot(
    userId: string,
    session: ClientSession | null,
  ): Promise<Record<string, unknown> | null> {
    return this.playerInventoryModel
      .findOne({ userId: new Types.ObjectId(userId) })
      .session(session)
      .lean<Record<string, unknown>>();
  }

  /**
   * M17: adds one owned row to `field` unless that asset id is there (atomic
   * guard). True when added.
   */
  async pushOwnedIfAbsent(
    userId: string,
    field: string,
    asset: Record<string, unknown> & { assetId: number },
    session: ClientSession | null,
  ): Promise<boolean> {
    const res = await this.playerInventoryModel.updateOne(
      {
        userId: new Types.ObjectId(userId),
        [`${field}.assetId`]: { $ne: asset.assetId },
      },
      { $push: { [field]: asset } },
      { session: session ?? undefined },
    );
    return res.modifiedCount > 0;
  }

  /**
   * G07: a timed row (a rented / test-driven car, its kit) becomes a
   * permanent one (buying the car, Car Trial #9). True when one was turned.
   */
  async claimTimedRow(
    userId: string,
    field: string,
    assetId: number,
    timedSources: readonly string[],
    set: { source: string; acquiredAt: Date },
    session: ClientSession | null,
  ): Promise<boolean> {
    const res = await this.playerInventoryModel.updateOne(
      {
        userId: new Types.ObjectId(userId),
        [field]: {
          $elemMatch: { assetId, source: { $in: [...timedSources] } },
        },
      },
      {
        $set: {
          [`${field}.$.source`]: set.source,
          [`${field}.$.acquiredAt`]: set.acquiredAt,
          [`${field}.$.isNew`]: true,
        },
      },
      { session: session ?? undefined },
    );
    return res.modifiedCount > 0;
  }

  /** G07: removes the timed rows a rental / test drive added (its source only). */
  async pullTimedRows(
    userId: string,
    rows: readonly { field: string; assetId: number }[],
    source: string,
  ): Promise<number> {
    const pull: Record<string, unknown> = {};
    for (const r of rows) {
      const ids = (
        (pull[r.field] as { assetId: { $in: number[] } } | undefined)?.assetId
          .$in ?? []
      ).concat(r.assetId);
      pull[r.field] = { assetId: { $in: ids }, source };
    }
    if (!Object.keys(pull).length) return 0;
    const res = await this.playerInventoryModel.updateOne(
      { userId: new Types.ObjectId(userId) },
      { $pull: pull },
    );
    return res.modifiedCount;
  }

  /** M17: one sticker by STK code (atomic guard). True when added. */
  async pushStickerIfAbsent(
    userId: string,
    code: string,
    source: string,
    at: Date,
    session: ClientSession | null,
  ): Promise<boolean> {
    const res = await this.playerInventoryModel.updateOne(
      { userId: new Types.ObjectId(userId), stickerCodes: { $ne: code } },
      {
        $push: {
          stickerCodes: code,
          stickerGrants: { code, source, acquiredAt: at },
        },
      },
      { session: session ?? undefined },
    );
    return res.modifiedCount > 0;
  }

  /** SET-14 export hook: newest first, one past the cap so a cut shows. */
  findForExport(userId: string): Promise<unknown[]> {
    return this.playerInventoryModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ _id: -1 })
      .limit(EXPORT_SECTION_LIMIT + 1)
      .lean<unknown[]>()
      .exec();
  }
}
