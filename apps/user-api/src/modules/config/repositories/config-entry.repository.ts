import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  isMongoTransactionsEnabled,
  runInMongoTransaction,
} from '@/common/mongo/transaction.util';
import {
  ConfigEntry,
  ConfigEntryDocument,
} from '../schemas/config-entry.schema';
import { ConfigEntryStatus } from '../types/config.types';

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

  async latestVersion(key: string): Promise<number> {
    const doc = await this.model
      .findOne({ key }, { version: 1 })
      .sort({ version: -1 })
      .lean<{ version: number }>();
    return doc?.version ?? 0;
  }

  async countForKey(key: string): Promise<number> {
    return this.model.countDocuments({ key });
  }

  /** Versions of a key, newest first (T35 history). */
  async history(
    key: string,
    page: { limit: number; skip: number },
  ): Promise<{ rows: ConfigEntryRow[]; total: number }> {
    const [rows, total] = await Promise.all([
      this.model
        .find({ key })
        .sort({ version: -1 })
        .skip(page.skip)
        .limit(page.limit)
        .lean<ConfigEntryRow[]>(),
      this.model.countDocuments({ key }),
    ]);
    return { rows, total };
  }

  /** Drafts of a key that were never activated, newest first. */
  findDrafts(key: string): Promise<ConfigEntryRow[]> {
    return this.model
      .find({ key, status: ConfigEntryStatus.DRAFT })
      .sort({ version: -1 })
      .lean<ConfigEntryRow[]>();
  }

  /** Records the LEAD sign-off on a version that is not active. */
  async approve(input: {
    key: string;
    version: number;
    approvedBy: string | null;
    reason: string | null;
    at: Date;
  }): Promise<ConfigEntryRow | null> {
    return this.model
      .findOneAndUpdate(
        {
          key: input.key,
          version: input.version,
          status: { $ne: ConfigEntryStatus.ACTIVE },
        },
        {
          $set: {
            approvedBy: toObjectId(input.approvedBy),
            approvedAt: input.at,
            approvalReason: input.reason,
          },
        },
        { returnDocument: 'after' },
      )
      .lean<ConfigEntryRow>();
  }

  /** Inserts the next version as a draft; retries once if another writer took the number. */
  async insertDraft(input: {
    key: string;
    payload: unknown;
    createdBy?: string | null;
    reason?: string | null;
    baseVersion?: number | null;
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
            baseVersion: input.baseVersion ?? null,
          },
        ]);
        return doc.toObject();
      } catch (err) {
        if (!isDuplicateKey(err) || attempt >= 1) throw err;
      }
    }
  }

  /**
   * Seeds version 1 as active for a key with no entries. Returns false when
   * another replica seeded it first.
   */
  async insertSeed(key: string, payload: unknown, at: Date): Promise<boolean> {
    try {
      await this.model.create([
        {
          key,
          version: 1,
          status: ConfigEntryStatus.ACTIVE,
          payload,
          activatedAt: at,
          reason: 'seed: registry default',
        },
      ]);
      return true;
    } catch (err) {
      if (isDuplicateKey(err)) return false;
      throw err;
    }
  }

  /**
   * Makes `version` the one active version of `key` (a draft, or a retired
   * version for rollback) and retires the previous one. Atomic inside a Mongo
   * transaction when MONGO_TRANSACTIONS=true; without a replica set the old
   * version is restored if the second step fails.
   */
  async activate(input: {
    key: string;
    version: number;
    activatedBy?: string | null;
    reason?: string | null;
    at: Date;
    /** BF61 A2-I4: the payload with its server-set fields stamped at go-live. */
    payload?: unknown;
  }): Promise<ActivationResult> {
    if (isMongoTransactionsEnabled()) {
      return runInMongoTransaction(this.model.db, (session) =>
        this.activateSteps(input, session),
      );
    }
    return this.activateSteps(input);
  }

  private async activateSteps(
    input: {
      key: string;
      version: number;
      activatedBy?: string | null;
      reason?: string | null;
      at: Date;
      /** BF61 A2-I4: the payload with its server-set fields stamped at go-live. */
      payload?: unknown;
    },
    session?: ClientSession,
  ): Promise<ActivationResult> {
    const { key, version, at } = input;
    const target = await this.model
      .findOne({ key, version })
      .session(session ?? null)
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
        { session, returnDocument: 'before' },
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
              ...(input.payload !== undefined
                ? { payload: input.payload }
                : {}),
            },
          },
          { session, returnDocument: 'after' },
        )
        .lean<ConfigEntryRow>();
    } catch (err) {
      if (!session) await this.restore(previous);
      if (isDuplicateKey(err)) {
        throw new ConflictException(`Config ${key} activation raced`);
      }
      throw err;
    }

    if (!current) {
      if (!session) await this.restore(previous);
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
