import {
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { gunzipSync, gzipSync } from 'node:zlib';
import { ClockService } from '../clock/clock.service';
import { InboxService } from '../inbox/inbox.service';
import { InboxMessageType } from '../inbox/types/inbox.types';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { EXPORT_SECTION_LIMIT } from '@/common/mongo/account-export';
import { AccountExportSources } from './account-export.sources';
import {
  DataExportRepository,
  DataExportRow,
} from './repositories/data-export.repository';
import { DataExportCode, DataExportView } from './types/settings.types';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The file lives as long as its Inbox row (90-day class, Notifications R18). */
const FILE_TTL_MS = 90 * DAY_MS;
/** A claim older than this is taken over (crashed worker). */
const STALE_CLAIM_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 3;
/** Under the 16 MB Mongo document limit with room for the other fields. */
const MAX_FILE_BYTES = 15 * 1024 * 1024;

/** Keys never written to the file, at any depth. */
const SECRET_KEY = /(secret|hash|token|password|authId)/i;
/** User fields that are server bookkeeping, not the Captain's data. */
const USER_INTERNAL = new Set([
  '__v',
  'role',
  'recentCompletedMatchIds',
  'liveStatus',
]);

/**
 * SET-14 data export (Legal Rule 2): request -> job builds a JSON file of the
 * Captain's records -> `DATA_EXPORT_READY` Inbox row (M07). The file is
 * downloaded by its owner only.
 */
@Injectable()
export class DataExportService {
  private readonly logger = new Logger(DataExportService.name);

  constructor(
    private readonly repo: DataExportRepository,
    private readonly sources: AccountExportSources,
    @Inject(forwardRef(() => InboxService))
    private readonly inbox: InboxService,
    private readonly clock: ClockService,
  ) {}

  async request(userId: string): Promise<{ data: DataExportView }> {
    const row = await this.repo.createPending(userId, this.clock.now());
    if (!row) {
      throw new ConflictException({
        code: DataExportCode.EXPORT_PENDING,
        message: 'A data export is already being prepared.',
      });
    }
    return { data: this.toView(row) };
  }

  async latest(userId: string): Promise<{ data: DataExportView | null }> {
    const row = await this.repo.findLatest(userId, this.clock.now());
    return { data: row ? this.toView(row) : null };
  }

  /** The JSON file of a ready export owned by `userId`. */
  async download(
    userId: string,
    id: string,
  ): Promise<{ filename: string; json: string }> {
    const row = await this.repo.findOwnedWithFile(userId, id, this.clock.now());
    if (!row) {
      throw new NotFoundException({
        code: DataExportCode.EXPORT_NOT_FOUND,
        message: 'No data export found.',
      });
    }
    if (row.status !== 'ready' || !row.file) {
      throw new ConflictException({
        code: DataExportCode.EXPORT_NOT_READY,
        message: 'This data export is not ready.',
      });
    }
    const file = Buffer.isBuffer(row.file)
      ? row.file
      : Buffer.from((row.file as { buffer: ArrayBuffer }).buffer);
    return {
      filename: `sultanx-data-${id}.json`,
      json: gunzipSync(file).toString('utf8'),
    };
  }

  /**
   * Builds up to `limit` due exports, then writes any missing Inbox rows.
   * Safe to run on several instances (atomic claim, idempotent Inbox write).
   */
  async processDue(limit = 5): Promise<{ built: number; notified: number }> {
    let built = 0;
    for (let i = 0; i < limit; i++) {
      const now = this.clock.now();
      const row = await this.repo.claimNext(
        now,
        new Date(now.getTime() - STALE_CLAIM_MS),
      );
      if (!row) break;
      if (await this.build(row)) built++;
    }

    let notified = 0;
    for (const row of await this.repo.findUnnotified(limit)) {
      try {
        await this.inbox.write({
          userId: String(row.userId),
          type: InboxMessageType.DATA_EXPORT_READY,
          sourceRef: `data_export:${String(row._id)}`,
          vars: { export_id: String(row._id) },
        });
        await this.repo.markNotified(row._id, this.clock.now());
        notified++;
      } catch (err) {
        this.logger.warn(
          `data export ${String(row._id)} inbox write failed: ${String(err)}`,
        );
      }
    }
    return { built, notified };
  }

  private async build(row: DataExportRow): Promise<boolean> {
    const claimedAt = row.claimedAt!;
    try {
      const userId = String(row.userId);
      const data = await this.collect(userId);
      if (!data) {
        await this.repo.markFailed(row._id, claimedAt, 'account not found');
        return false;
      }
      const readyAt = this.clock.now();
      const file = gzipSync(
        JSON.stringify({
          format: 'sultanx-account-export',
          version: 1,
          export_id: String(row._id),
          generated_at: readyAt.toISOString(),
          ...data,
        }),
      );
      if (file.length > MAX_FILE_BYTES) {
        await this.repo.markFailed(row._id, claimedAt, 'file too large');
        return false;
      }
      return await this.repo.markReady(
        row._id,
        claimedAt,
        file,
        readyAt,
        new Date(readyAt.getTime() + FILE_TTL_MS),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`data export ${String(row._id)} failed: ${message}`);
      if (row.attempts >= MAX_ATTEMPTS) {
        await this.repo.markFailed(row._id, claimedAt, message);
      } else {
        await this.repo.release(row._id, claimedAt, message);
      }
      return false;
    }
  }

  private async collect(
    userId: string,
  ): Promise<Record<string, unknown> | null> {
    const user = await this.sources.account(userId);
    if (!user) return null;
    const account = sanitize(
      Object.fromEntries(
        Object.entries(user).filter(([k]) => !USER_INTERNAL.has(k)),
      ),
    );
    const signIn = (await this.sources.signInMethods(userId)).map((p) => ({
      method: AuthType[p.authType]?.toLowerCase() ?? String(p.authType),
      status: p.status,
    }));

    const sections: Record<string, unknown> = {};
    const truncated: string[] = [];
    for (const s of this.sources.sections()) {
      const rows = await s.read(userId);
      if (rows.length > EXPORT_SECTION_LIMIT) {
        rows.length = EXPORT_SECTION_LIMIT;
        truncated.push(s.section);
      }
      sections[s.section] = sanitize(rows);
    }
    return {
      account,
      sign_in_methods: signIn,
      ...sections,
      truncated_sections: truncated,
    };
  }

  /** Account purge (`data-exports` step): requests and their files. */
  async deleteByUserId(userId: string): Promise<number> {
    return this.repo.deleteByUserId(userId);
  }

  private toView(row: DataExportRow): DataExportView {
    return {
      id: String(row._id),
      status: row.status,
      requested_at: row.requestedAt.toISOString(),
      ready_at: row.readyAt?.toISOString() ?? null,
      expires_at: row.expiresAt?.toISOString() ?? null,
      bytes: row.bytes ?? null,
    };
  }
}

/** Plain JSON copy without secret-like keys; ObjectIds and Dates as strings. */
export function sanitize(value: unknown): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) return value.map(sanitize);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const v = value as { _bsontype?: string; toString(): string };
    if (v._bsontype === 'ObjectId') return v.toString();
    if (Buffer.isBuffer(value)) return undefined;
    const out: Record<string, unknown> = {};
    for (const [k, inner] of Object.entries(value)) {
      if (k === '__v' || SECRET_KEY.test(k)) continue;
      const clean = sanitize(inner);
      if (clean !== undefined) out[k] = clean;
    }
    return out;
  }
  return value;
}
