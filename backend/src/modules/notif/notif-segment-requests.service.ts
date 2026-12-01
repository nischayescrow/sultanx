import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AdminAuditService } from '@/modules/admin-audit/admin-audit.service';
import { ClockService } from '@/modules/clock/clock.service';
import { MailerService } from '@/modules/mailer/mailer.service';
import { UserRole } from '@/modules/user/schemas/user.schema';
import {
  SegmentRequest,
  type SegmentRequestDocument,
} from './schemas/segment-request.schema';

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
}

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

  async list(limit = 50): Promise<SegmentRequestView[]> {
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
  };
}
