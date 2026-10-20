import { Types } from 'mongoose';
import type { MongoEntity } from '@/types/common.type';
import type { LxpBoost } from '../schemas/lxp-boost.schema';
import type { LxpBoostSource } from '../types/lxp-boost.types';

type Row = MongoEntity<LxpBoost>;

/** Test double for LxpBoostRepository (unique `sourceRef`, same queries). */
export class InMemoryLxpBoosts {
  rows: Row[] = [];

  insertOnce(data: {
    userId: string;
    source: LxpBoostSource;
    sourceRef: string;
    multiplier: number;
    startsAt: Date;
    endsAt: Date;
  }): Promise<Row> {
    const found = this.rows.find((r) => r.sourceRef === data.sourceRef);
    if (found) return Promise.resolve({ ...found });
    const row: Row = {
      ...data,
      _id: new Types.ObjectId(),
      userId: new Types.ObjectId(data.userId),
      createdAt: new Date(),
    };
    this.rows.push(row);
    return Promise.resolve({ ...row });
  }

  findActive(userId: string, at: Date): Promise<Row[]> {
    return Promise.resolve(
      this.rows
        .filter(
          (r) =>
            String(r.userId) === userId &&
            r.startsAt.getTime() <= at.getTime() &&
            r.endsAt.getTime() > at.getTime(),
        )
        .sort((a, b) => b.multiplier - a.multiplier),
    );
  }

  findBySourceRef(sourceRef: string): Promise<Row | null> {
    return Promise.resolve(
      this.rows.find((r) => r.sourceRef === sourceRef) ?? null,
    );
  }

  deleteByUserId(userId: string): Promise<number> {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => String(r.userId) !== userId);
    return Promise.resolve(before - this.rows.length);
  }
}
