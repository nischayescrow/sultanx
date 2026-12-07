import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ConfigSnapshot,
  ConfigSnapshotDocument,
  PinnedVersion,
} from '../schemas/config-snapshot.schema';

@Injectable()
export class ConfigSnapshotRepository {
  constructor(
    @InjectModel(ConfigSnapshot.name)
    private readonly model: Model<ConfigSnapshotDocument>,
  ) {}

  /** Insert-once: an existing snapshot with the same id is never changed. */
  async ensure(id: string, versions: PinnedVersion[]): Promise<void> {
    try {
      await this.model.updateOne(
        { _id: id },
        { $setOnInsert: { versions } },
        { upsert: true },
      );
    } catch (err) {
      // Two writers upserting the same new id: the other insert won.
      if ((err as { code?: number })?.code !== 11000) throw err;
    }
  }

  async find(id: string): Promise<PinnedVersion[] | null> {
    const doc = await this.model
      .findById(id)
      .lean<{ versions: PinnedVersion[] }>();
    return doc?.versions ?? null;
  }
}
