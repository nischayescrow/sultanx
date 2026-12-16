import { ConflictException, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import type {
  ActivationResult,
  ConfigEntryRow,
} from '../repositories/config-entry.repository';
import type { PinnedVersion } from '../schemas/config-snapshot.schema';
import { ConfigEntryStatus } from '../types/config.types';

/** Test double for ConfigEntryRepository with the same activation semantics. */
export class InMemoryConfigEntries {
  rows: ConfigEntryRow[] = [];
  /** Throw inside activation after the old version was retired (atomicity tests). */
  failActivationStep = false;

  findActive(key: string) {
    return Promise.resolve(
      this.clone(
        this.rows.find(
          (r) => r.key === key && r.status === ConfigEntryStatus.ACTIVE,
        ),
      ),
    );
  }

  findVersion(key: string, version: number) {
    return Promise.resolve(
      this.clone(this.rows.find((r) => r.key === key && r.version === version)),
    );
  }

  latestVersion(key: string) {
    return Promise.resolve(
      Math.max(
        0,
        ...this.rows.filter((r) => r.key === key).map((r) => r.version),
      ),
    );
  }

  countForKey(key: string) {
    return Promise.resolve(this.rows.filter((r) => r.key === key).length);
  }

  history(key: string, page: { limit: number; skip: number }) {
    const all = this.rows
      .filter((r) => r.key === key)
      .sort((a, b) => b.version - a.version);
    return Promise.resolve({
      rows: all
        .slice(page.skip, page.skip + page.limit)
        .map((r) => this.clone(r)!),
      total: all.length,
    });
  }

  findDrafts(key: string) {
    return Promise.resolve(
      this.rows
        .filter((r) => r.key === key && r.status === ConfigEntryStatus.DRAFT)
        .sort((a, b) => b.version - a.version)
        .map((r) => this.clone(r)!),
    );
  }

  approve(input: {
    key: string;
    version: number;
    approvedBy: string | null;
    reason: string | null;
    at: Date;
  }) {
    const row = this.rows.find(
      (r) =>
        r.key === input.key &&
        r.version === input.version &&
        r.status !== ConfigEntryStatus.ACTIVE,
    );
    if (!row) return Promise.resolve(null);
    row.approvedBy =
      input.approvedBy && Types.ObjectId.isValid(input.approvedBy)
        ? new Types.ObjectId(input.approvedBy)
        : null;
    row.approvedAt = input.at;
    row.approvalReason = input.reason;
    return Promise.resolve(this.clone(row));
  }

  async insertDraft(input: {
    key: string;
    payload: unknown;
    createdBy?: string | null;
    reason?: string | null;
    baseVersion?: number | null;
  }) {
    const row = this.row(input.key, (await this.latestVersion(input.key)) + 1);
    row.baseVersion = input.baseVersion ?? null;
    row.status = ConfigEntryStatus.DRAFT;
    row.payload = structuredClone(input.payload);
    row.reason = input.reason ?? null;
    // Same as the Mongo repo (BF34a #15 reads the drafter of an `ab` version).
    row.createdBy =
      input.createdBy && Types.ObjectId.isValid(input.createdBy)
        ? new Types.ObjectId(input.createdBy)
        : null;
    this.rows.push(row);
    return this.clone(row)!;
  }

  insertSeed(key: string, payload: unknown, at: Date) {
    if (this.rows.some((r) => r.key === key)) return Promise.resolve(false);
    const row = this.row(key, 1);
    row.status = ConfigEntryStatus.ACTIVE;
    row.payload = structuredClone(payload);
    row.activatedAt = at;
    this.rows.push(row);
    return Promise.resolve(true);
  }

  /** Mirrors the transactional path: all or nothing. */
  activate(input: {
    key: string;
    version: number;
    activatedBy?: string | null;
    reason?: string | null;
    at: Date;
    payload?: unknown;
  }): Promise<ActivationResult> {
    const before = structuredClone(this.rows);
    const target = this.rows.find(
      (r) => r.key === input.key && r.version === input.version,
    );
    if (!target) return Promise.reject(new NotFoundException());
    const previous =
      this.rows.find(
        (r) => r.key === input.key && r.status === ConfigEntryStatus.ACTIVE,
      ) ?? null;
    const previousCopy = this.clone(previous ?? undefined) ?? null;
    if (previous) previous.status = ConfigEntryStatus.RETIRED;
    if (this.failActivationStep) {
      this.rows = before;
      return Promise.reject(new ConflictException('simulated failure'));
    }
    target.status = ConfigEntryStatus.ACTIVE;
    target.activatedAt = input.at;
    if (input.payload !== undefined) target.payload = input.payload;
    return Promise.resolve({
      previous: previousCopy,
      current: this.clone(target)!,
    });
  }

  private row(key: string, version: number): ConfigEntryRow {
    return {
      _id: new Types.ObjectId(),
      key,
      version,
      status: ConfigEntryStatus.DRAFT,
      payload: null,
      createdBy: null,
      activatedBy: null,
      baseVersion: null,
      activatedAt: null,
      retiredAt: null,
      reason: null,
      approvedBy: null,
      approvedAt: null,
      approvalReason: null,
    };
  }

  private clone(row: ConfigEntryRow | undefined): ConfigEntryRow | null {
    if (!row) return null;
    // structuredClone turns an ObjectId into a plain object; keep the ids
    // as they are (BF61 A2-I2 compares drafter and approver).
    return {
      ...structuredClone({
        ...row,
        createdBy: null,
        approvedBy: null,
        activatedBy: null,
      }),
      createdBy: row.createdBy,
      approvedBy: row.approvedBy,
      activatedBy: row.activatedBy,
    };
  }
}

export class InMemoryConfigSnapshots {
  readonly docs = new Map<string, PinnedVersion[]>();

  ensure(id: string, versions: PinnedVersion[]) {
    if (!this.docs.has(id)) this.docs.set(id, structuredClone(versions));
    return Promise.resolve();
  }

  find(id: string) {
    return Promise.resolve(this.docs.get(id) ?? null);
  }
}

/** RedisService + raw client doubles (no Redis); `publish` records messages. */
export function fakeRedis() {
  const store = new Map<string, string>();
  const published: Array<{ channel: string; message: string }> = [];
  const handlers: Array<(channel: string, message: string) => void> = [];
  const service = {
    get: (key: string) => Promise.resolve(store.get(key) ?? null),
    set: (key: string, data: unknown) => {
      store.set(key, JSON.stringify(data));
      return Promise.resolve('OK');
    },
    del: (key: string) => {
      store.delete(key);
      return Promise.resolve(1);
    },
    subscribe: () => Promise.resolve(1),
    gerSubscriber: () => ({
      on: (_event: string, handler: (c: string, m: string) => void) => {
        handlers.push(handler);
      },
    }),
  };
  const client = {
    publish: (channel: string, message: string) => {
      published.push({ channel, message });
      return Promise.resolve(1);
    },
  };
  /** Delivers a pub/sub message as if another replica published it. */
  const deliver = (channel: string, message: string) =>
    handlers.forEach((h) => h(channel, message));
  return { service, client, store, published, deliver };
}
