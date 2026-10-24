import { Types } from 'mongoose';
import type { MongoEntity } from '@/types/common.type';
import {
  DailyClaim,
  DailyClaimItemStatus,
  DailyClaimStatus,
} from '../schemas/daily-claim.schema';
import type {
  DailyClaimInsert,
  DailyClaimResults,
} from '../repository/daily-claim.repository';

type Row = MongoEntity<DailyClaim>;

/**
 * Test double for DailyClaimRepository: unique (userId, dayKey), unique
 * `item.grantKey` (Day 7 exclusives), CAS complete.
 */
export class InMemoryDailyClaims {
  rows: Row[] = [];

  insertPending(
    data: DailyClaimInsert,
  ): Promise<{ row: Row; inserted: boolean }> {
    const found = this.rows.find(
      (r) => String(r.userId) === data.userId && r.dayKey === data.dayKey,
    );
    if (found) return Promise.resolve({ row: clone(found), inserted: false });
    const grantKey = data.item?.grantKey;
    if (grantKey && this.rows.some((r) => r.item?.grantKey === grantKey)) {
      const item = { ...data.item! };
      delete item.grantKey;
      return this.insertPending({
        ...data,
        item: { ...item, status: DailyClaimItemStatus.ALREADY_OWNED },
      });
    }
    const now = new Date();
    const row: Row = {
      ...clone(data),
      _id: new Types.ObjectId(),
      userId: new Types.ObjectId(data.userId),
      status: DailyClaimStatus.PENDING,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.push(row);
    return Promise.resolve({ row: clone(row), inserted: true });
  }

  findByUserDay(userId: string, dayKey: string): Promise<Row | null> {
    const row = this.rows.find(
      (r) => String(r.userId) === userId && r.dayKey === dayKey,
    );
    return Promise.resolve(row ? clone(row) : null);
  }

  findById(id: Types.ObjectId | string): Promise<Row | null> {
    const row = this.rows.find((r) => String(r._id) === String(id));
    return Promise.resolve(row ? clone(row) : null);
  }

  findInRange(userId: string, fromKey: string, toKey: string): Promise<Row[]> {
    return Promise.resolve(
      this.rows
        .filter(
          (r) =>
            String(r.userId) === userId &&
            r.dayKey >= fromKey &&
            r.dayKey <= toKey,
        )
        .map(clone),
    );
  }

  existsForUser(userId: string): Promise<boolean> {
    return Promise.resolve(this.rows.some((r) => String(r.userId) === userId));
  }

  hasEarnedItem(userId: string, itemId: string): Promise<boolean> {
    return Promise.resolve(
      this.rows.some(
        (r) =>
          String(r.userId) === userId &&
          r.status === DailyClaimStatus.COMPLETE &&
          r.item?.itemId === itemId &&
          (r.item.status === DailyClaimItemStatus.GRANTED ||
            r.item.status === DailyClaimItemStatus.PENDING_CATALOG),
      ),
    );
  }

  complete(
    id: Types.ObjectId,
    results: DailyClaimResults,
  ): Promise<Row | null> {
    const row = this.rows.find(
      (r) =>
        String(r._id) === String(id) && r.status === DailyClaimStatus.PENDING,
    );
    if (!row) return Promise.resolve(null);
    Object.assign(row, clone(results), {
      status: DailyClaimStatus.COMPLETE,
      updatedAt: new Date(),
    });
    return Promise.resolve(clone(row));
  }

  deleteByUserId(userId: string): Promise<number> {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => String(r.userId) !== userId);
    return Promise.resolve(before - this.rows.length);
  }
}

/** Deep copy that keeps ObjectId and Date instances (structuredClone drops ObjectId). */
function clone<T>(value: T): T {
  if (value instanceof Types.ObjectId) return value;
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (Array.isArray(value)) {
    return (value as unknown[]).map((v) => clone(v)) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, clone(v)]),
    ) as T;
  }
  return value;
}
