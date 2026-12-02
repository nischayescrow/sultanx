import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { ClockService } from '@/modules/clock/clock.service';
import { MailerService } from '@/modules/mailer/mailer.service';
import { UserRole } from '@/modules/user/schemas/user.schema';
import {
  WAREHOUSE_READER,
  type WarehouseReader,
} from '@/modules/warehouse/warehouse.types';
import { NOTIF_SEGMENTS } from './notif-segments';
import {
  SegmentRequest,
  type SegmentRequestDocument,
  type SegmentRequestStatus,
} from './schemas/segment-request.schema';

/**
 * Maulik §108 #7 (interim until Ashish answers §68): the roles, besides
 * ADMIN (who always passes the admin guard), that move a segment request
 * Requested → In build → Live. Empty = ADMIN only. The one place to change
 * when Ashish names another role.
 */
export const SEGMENT_REQUEST_MOVERS: readonly UserRole[] = [];

/**
 * The only moves: one step forward, or Rejected (Maulik §109) from
 * Requested or In build. Live and Rejected are closed.
 */
const NEXT_STATUS: Record<
  SegmentRequestStatus,
  readonly SegmentRequestStatus[]
> = {
  requested: ['in_build', 'rejected'],
  in_build: ['live', 'rejected'],
  live: [],
  rejected: [],
};

export interface SegmentRequestMove {
  status: SegmentRequestStatus;
  /** Library id the request waits for; only with `in_build`. */
  segment_id?: string | null;
  reason?: string | null;
}

export interface SegmentRequestInput {
  name: string;
  logic: string;
  use?: string | null;
  reason: string;
}

export interface SegmentRequestView {
  id: string;
  request_id: string;
  name: string;
  logic: string;
  use: string | null;
  reason: string;
  requester_role: string;
  mail_result: string | null;
  created_at: string;
  status: SegmentRequestStatus;
  segment_id: string | null;
  status_at: string | null;
  /** Maulik §109: the reason ADMIN gave for Rejected; null otherwise. */
  reject_reason: string | null;
}

/** Maulik §110 #1: the segment library's id format (`SG-01`, `SG-17`, …). */
export const SEGMENT_LIBRARY_ID = /^SG-\d{2,3}$/;

export const segmentRequestCode = (n: number) =>
  `SRQ-${String(n).padStart(4, '0')}`;

type Row = SegmentRequest & { _id: Types.ObjectId };

/**
 * BF34b NEW-15: "Request new segment (ticket to analytics)". Stores the
 * request, writes the audit row and emails the analytics role (NEW-5
 * mailer; `no_recipient` until MAIL_TO_ANALYTICS is set).
 */
@Injectable()
export class NotifSegmentRequestsService {
  constructor(
    @InjectModel(SegmentRequest.name)
    private readonly model: Model<SegmentRequestDocument>,
    private readonly clock: ClockService,
    private readonly audit: AdminAuditService,
    @Optional() private readonly mailer?: MailerService,
    // §108 #7: BigQuery-backed segment ids (the import) count as library.
    @Optional()
    @Inject(WAREHOUSE_READER)
    private readonly warehouse?: WarehouseReader,
  ) {}

  async create(
    input: SegmentRequestInput,
    actor: { actorId: string | null; role: UserRole },
  ): Promise<SegmentRequestView> {
    const role = UserRole[actor.role] ?? String(actor.role);
    const row = await this.insert(input, actor.actorId, role);
    const code = segmentRequestCode(row.requestNo);
    await this.audit.record(
      {
        target: `notif_segment_request:${code}`,
        before: null,
        after: { name: row.name, logic: row.logic, use: row.use },
        reason: row.reason,
      },
      { actorId: actor.actorId },
    );
    const mail = await this.mailer?.send({
      template: 'segment_request',
      role: 'analytics',
      ref: `notif_segment_request:${code}`,
      at: this.clock.now(),
      vars: {
        request_id: code,
        name: row.name,
        logic: row.logic,
        use: row.use,
        reason: row.reason,
        requester_role: role,
      },
    });
    const mailResult = mail?.result ?? null;
    await this.model.updateOne({ _id: row._id }, { $set: { mailResult } });
    return toView({ ...row, mailResult });
  }

  /**
   * Maulik §108 #7: ADMIN (plus `SEGMENT_REQUEST_MOVERS`) moves a request one
   * step: Requested → In build (optionally naming the library segment id it
   * waits for) → Live. Maulik §109: or to Rejected from Requested / In build,
   * reason required. Audited (old → new status).
   * Maulik §110: the id is in the library format and not linked to another
   * open request; ADMIN may change it while In build (audited); an id
   * already in the library sends the request straight to Live (audited).
   */
  async move(
    id: string,
    body: SegmentRequestMove,
    actor: { actorId: string | null },
  ): Promise<SegmentRequestView> {
    const row = Types.ObjectId.isValid(id)
      ? await this.model.findById(id).lean<Row>()
      : null;
    if (!row) {
      throw new NotFoundException({ code: 'NOTIF_SEGMENT_REQUEST_NOT_FOUND' });
    }
    const from = row.status ?? 'requested';
    const next = NEXT_STATUS[from];
    // §110 #3: In build → In build changes the library segment id.
    const changeId = from === 'in_build' && body.status === 'in_build';
    if (changeId && !body.segment_id) {
      throw new ConflictException({
        code: 'NOTIF_SEGMENT_REQUEST_BAD_MOVE',
        message: 'Give the new library segment id',
      });
    }
    if (!changeId && !next.includes(body.status)) {
      throw new ConflictException({
        code: 'NOTIF_SEGMENT_REQUEST_BAD_MOVE',
        message: `A ${from} request can only move to ${next.length ? next.join(' or ') : `nothing (it is ${from})`}`,
      });
    }
    const reason = body.reason?.trim() || null;
    if (body.status === 'rejected' && !reason) {
      throw new BadRequestException({
        code: 'NOTIF_SEGMENT_REQUEST_REASON_REQUIRED',
        message: 'Rejecting a segment request needs a reason',
      });
    }
    if (body.segment_id && body.status !== 'in_build') {
      throw new ConflictException({
        code: 'NOTIF_SEGMENT_REQUEST_BAD_MOVE',
        message: 'The library segment id is set when the request goes In build',
      });
    }
    const segmentId =
      body.status === 'in_build'
        ? (body.segment_id ?? null)
        : (row.segmentId ?? null);
    if (body.status === 'in_build' && segmentId) {
      await this.assertSegmentIdFree(segmentId, row);
    }
    const moved = await this.apply(row, body.status, segmentId, {
      actorId: actor.actorId,
      reason,
    });
    // §110 #2: an id already in the library goes straight to Live.
    if (
      body.status === 'in_build' &&
      segmentId &&
      (await this.libraryIds()).has(segmentId)
    ) {
      return this.apply(
        { ...row, status: 'in_build', segmentId },
        'live',
        segmentId,
        {
          actorId: null,
          reason: `segment ${segmentId} is in the segment library`,
        },
      );
    }
    return moved;
  }

  /**
   * Maulik §110 #1: library format, and not linked to another open request
   * (Requested / In build).
   */
  private async assertSegmentIdFree(segmentId: string, row: Row) {
    if (!SEGMENT_LIBRARY_ID.test(segmentId)) {
      throw new BadRequestException({
        code: 'NOTIF_SEGMENT_REQUEST_BAD_SEGMENT_ID',
        message: 'The library segment id looks like SG-17',
      });
    }
    const taken = await this.model
      .findOne({
        _id: { $ne: row._id },
        segmentId,
        status: { $in: ['requested', 'in_build', null] },
      })
      .lean<Row>();
    if (taken) {
      throw new ConflictException({
        code: 'NOTIF_SEGMENT_REQUEST_SEGMENT_ID_TAKEN',
        message: `${segmentId} is already linked to ${segmentRequestCode(taken.requestNo)}`,
      });
    }
  }

  /**
   * Maulik §108 #7: an In build request whose segment id now shows in the
   * segment library (`NOTIF_SEGMENTS`, or a warehouse import row) turns
   * Live by itself, with a SYSTEM audit row. Runs before each list read.
   */
  async syncLive(): Promise<number> {
    const waiting = await this.model
      .find({ status: 'in_build', segmentId: { $ne: null } })
      .lean<Row[]>();
    if (!waiting.length) return 0;
    const library = await this.libraryIds();
    let moved = 0;
    for (const row of waiting) {
      if (!row.segmentId || !library.has(row.segmentId)) continue;
      try {
        await this.apply(row, 'live', row.segmentId, {
          actorId: null,
          reason: `segment ${row.segmentId} is in the segment library`,
        });
        moved += 1;
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
      }
    }
    return moved;
  }

  private async libraryIds(): Promise<Set<string>> {
    const ids = new Set(NOTIF_SEGMENTS.map((s) => s.id));
    const read = this.warehouse
      ? await this.warehouse.segmentCounts().catch(() => null)
      : null;
    for (const id of Object.keys(read?.rows ?? {})) ids.add(id);
    return ids;
  }

  /** Conditional on the status read, so a race never moves it twice. */
  private async apply(
    row: Row,
    to: SegmentRequestStatus,
    segmentId: string | null,
    by: { actorId: string | null; reason: string | null },
  ): Promise<SegmentRequestView> {
    const from = row.status ?? 'requested';
    const statusAt = this.clock.now();
    const res = await this.model.updateOne(
      {
        _id: row._id,
        status: from === 'requested' ? { $in: ['requested', null] } : from,
      },
      {
        $set: {
          status: to,
          segmentId,
          statusAt,
          ...(to === 'rejected' ? { rejectReason: by.reason } : {}),
        },
      },
    );
    if (res.matchedCount === 0) {
      throw new ConflictException({
        code: 'NOTIF_SEGMENT_REQUEST_MOVED',
        message: 'The request was moved by someone else; reload',
      });
    }
    const code = segmentRequestCode(row.requestNo);
    await this.audit.record(
      {
        target: `notif_segment_request:${code}`,
        before: { status: from, segment_id: row.segmentId ?? null },
        after: { status: to, segment_id: segmentId },
        reason: by.reason,
      },
      { actorId: by.actorId },
    );
    return toView({
      ...row,
      status: to,
      segmentId,
      statusAt,
      ...(to === 'rejected' ? { rejectReason: by.reason } : {}),
    });
  }

  async list(limit = 50): Promise<SegmentRequestView[]> {
    await this.syncLive();
    const rows = await this.model
      .find()
      .sort({ requestNo: -1 })
      .limit(limit)
      .lean<Row[]>();
    return rows.map(toView);
  }

  /** Next request number; retried when another writer took it. */
  private async insert(
    input: SegmentRequestInput,
    actorId: string | null,
    role: string,
  ): Promise<Row> {
    for (let attempt = 0; ; attempt += 1) {
      const last = await this.model
        .findOne({}, { requestNo: 1 })
        .sort({ requestNo: -1 })
        .lean<{ requestNo: number }>();
      try {
        const doc = await this.model.create({
          requestNo: (last?.requestNo ?? 0) + 1,
          name: input.name,
          logic: input.logic,
          use: input.use ?? null,
          reason: input.reason,
          requesterId:
            actorId && Types.ObjectId.isValid(actorId)
              ? new Types.ObjectId(actorId)
              : null,
          requesterRole: role,
          mailResult: null,
        });
        return doc.toObject();
      } catch (error) {
        if ((error as { code?: number }).code !== 11000 || attempt >= 2)
          throw error;
      }
    }
  }
}

function toView(r: Row): SegmentRequestView {
  return {
    id: String(r._id),
    request_id: segmentRequestCode(r.requestNo),
    name: r.name,
    logic: r.logic,
    use: r.use ?? null,
    reason: r.reason,
    requester_role: r.requesterRole,
    mail_result: r.mailResult ?? null,
    created_at: (r.createdAt ?? new Date(0)).toISOString(),
    status: r.status ?? 'requested',
    segment_id: r.segmentId ?? null,
    status_at: r.statusAt ? r.statusAt.toISOString() : null,
    reject_reason: r.rejectReason ?? null,
  };
}
