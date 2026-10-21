import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  ConfigEntry,
  ConfigEntryDocument,
} from '../schemas/config-entry.schema';
import { ConfigEntryStatus } from '../types/game-config.types';

export type ConfigEntryRow = MongoEntity<ConfigEntry>;

export interface ActivationResult {
  previous: ConfigEntryRow | null;
  current: ConfigEntryRow;
}

function toObjectId(id?: string | null): Types.ObjectId | null {
  return id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null;
}

function isDuplicateKey(err: unknown): boolean {
  return (err as { code?: number })?.code === 11000;
}

/**
 * Same writes as DriftGame's ConfigEntryRepository (non-transaction path:
 * the local Mongo is not a replica set). Versions are never edited or deleted.
 */
@Injectable()
export class ConfigEntryRepository {
  constructor(
    @InjectModel(ConfigEntry.name)
    private readonly model: Model<ConfigEntryDocument>,
  ) {}

  findActive(key: string): Promise<ConfigEntryRow | null> {
    return this.model
      .findOne({ key, status: ConfigEntryStatus.ACTIVE })
      .lean<ConfigEntryRow>();
  }

  findVersion(key: string, version: number): Promise<ConfigEntryRow | null> {
    return this.model.findOne({ key, version }).lean<ConfigEntryRow>();
  }

  /** Newest first. */
  listVersions(key: string, limit: number): Promise<ConfigEntryRow[]> {
    return this.model
      .find({ key })
      .sort({ version: -1 })
      .limit(limit)
      .lean<ConfigEntryRow[]>();
  }

  /** Active version per key, for the overview. */
  async activeVersions(): Promise<Map<string, ConfigEntryRow>> {
    const rows = await this.model
      .find({ status: ConfigEntryStatus.ACTIVE })
      .lean<ConfigEntryRow[]>();
    return new Map(rows.map((row) => [row.key, row]));
  }

  async latestVersion(key: string): Promise<number> {
    const doc = await this.model
      .findOne({ key }, { version: 1 })
      .sort({ version: -1 })
      .lean<{ version: number }>();
    return doc?.version ?? 0;
  }

  /** Inserts the next version as a draft; retries once if another writer took the number. */
  async insertDraft(input: {
    key: string;
    payload: unknown;
    createdBy?: string | null;
    reason?: string | null;
  }): Promise<ConfigEntryRow> {
    for (let attempt = 0; ; attempt++) {
      const version = (await this.latestVersion(input.key)) + 1;
      try {
        const [doc] = await this.model.create([
          {
            key: input.key,
            version,
            status: ConfigEntryStatus.DRAFT,
            payload: input.payload,
            createdBy: toObjectId(input.createdBy),
            reason: input.reason ?? null,
          },
        ]);
        return doc.toObject();
      } catch (err) {
        if (!isDuplicateKey(err) || attempt >= 1) throw err;
      }
    }
  }

  /**
   * Makes `version` the one active version of `key` (a draft, or a retired
   * version for rollback) and retires the previous one. The old version is
   * restored if the second step fails.
   */
  async activate(input: {
    key: string;
    version: number;
    activatedBy?: string | null;
    reason?: string | null;
    at: Date;
  }): Promise<ActivationResult> {
    const { key, version, at } = input;
    const target = await this.model
      .findOne({ key, version })
      .lean<ConfigEntryRow>();
    if (!target) {
      throw new NotFoundException(`Config ${key} v${version} not found`);
    }
    if (target.status === ConfigEntryStatus.ACTIVE) {
      return { previous: target, current: target };
    }

    const previous = await this.model
      .findOneAndUpdate(
        { key, status: ConfigEntryStatus.ACTIVE },
        { $set: { status: ConfigEntryStatus.RETIRED, retiredAt: at } },
        { returnDocument: 'before' },
      )
      .lean<ConfigEntryRow>();

    let current: ConfigEntryRow | null = null;
    try {
      current = await this.model
        .findOneAndUpdate(
          { key, version, status: target.status },
          {
            $set: {
              status: ConfigEntryStatus.ACTIVE,
              activatedBy: toObjectId(input.activatedBy),
              activatedAt: at,
              retiredAt: null,
              reason: input.reason ?? target.reason ?? null,
            },
          },
          { returnDocument: 'after' },
        )
        .lean<ConfigEntryRow>();
    } catch (err) {
      await this.restore(previous);
      if (isDuplicateKey(err)) {
        throw new ConflictException(`Config ${key} activation raced`);
      }
      throw err;
    }

    if (!current) {
      await this.restore(previous);
      throw new ConflictException(`Config ${key} v${version} changed`);
    }
    return { previous, current };
  }

  private async restore(previous: ConfigEntryRow | null): Promise<void> {
    if (!previous) return;
    await this.model.updateOne(
      { _id: previous._id, status: ConfigEntryStatus.RETIRED },
      { $set: { status: ConfigEntryStatus.ACTIVE, retiredAt: null } },
    );
  }
}
