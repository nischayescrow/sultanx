import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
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
  DesignChangeRequest,
  type DesignChangeRequestDocument,
  type DesignChangeStatus,
} from './schemas/design-change-request.schema';

export interface DesignChangeInput {
  gdd_doc: string;
  gdd_rule: string;
  change: string;
  reason: string;
  source_page?: string | null;
}

export interface DesignChangeView {
  id: string;
  request_id: string;
  gdd_doc: string;
  gdd_rule: string;
  change: string;
  reason: string;
  source_page: string | null;
  proposer_id: string | null;
  proposer_role: string;
  mail_result: string | null;
  created_at: string;
  status: DesignChangeStatus;
  status_reason: string | null;
  status_by: string | null;
  status_at: string | null;
}

/**
 * Row 12: the arrows Submitted → In review → Accepted / Rejected / Parked.
 * Row 17: Ashish can reopen a Parked request (Parked → In review).
 * Accepted and Rejected stay closed.
 */
export const DESIGN_CHANGE_NEXT: Readonly<
  Record<DesignChangeStatus, readonly DesignChangeStatus[]>
> = {
  submitted: ['in_review'],
  in_review: ['accepted', 'rejected', 'parked'],
  accepted: [],
  rejected: [],
  parked: ['in_review'],
};

/** Ashish has the DESIGN role (he gets the request email and the list). */
export const DESIGN_CHANGE_CLOSER = UserRole.DESIGN;

export const requestCode = (n: number) => `DCR-${String(n).padStart(4, '0')}`;

type RequestRow = DesignChangeRequest & { _id: Types.ObjectId };

/**
 * BF34b NEW-6: stores a design-change request, emails Ashish (role `design`,
 * NEW-5) and lists the requests in the admin. Nothing else changes.
 */
@Injectable()
export class DesignChangeService {
  constructor(
    @InjectModel(DesignChangeRequest.name)
    private readonly model: Model<DesignChangeRequestDocument>,
    private readonly clock: ClockService,
    private readonly audit: AdminAuditService,
    @Optional() private readonly mailer?: MailerService,
  ) {}

  async create(
    input: DesignChangeInput,
    actor: { actorId: string | null; role: UserRole },
  ): Promise<DesignChangeView> {
    const proposerRole = UserRole[actor.role] ?? String(actor.role);
    const row = await this.insert(input, actor.actorId, proposerRole);
    const code = requestCode(row.requestNo);
    await this.audit.record(
      {
        target: `design_change:${code}`,
        before: null,
        after: {
          gdd_doc: row.gddDoc,
          gdd_rule: row.gddRule,
          change: row.change,
          source_page: row.sourcePage,
        },
        reason: row.reason,
      },
      { actorId: actor.actorId },
    );
    const mail = await this.mailer?.send({
      template: 'design_change_request',
      role: 'design',
      ref: `design_change:${code}`,
      at: this.clock.now(),
      vars: {
        request_id: code,
        gdd_doc: row.gddDoc,
        gdd_rule: row.gddRule,
        change: row.change,
        reason: row.reason,
        proposer_role: proposerRole,
      },
    });
    const mailResult = mail?.result ?? null;
    await this.model.updateOne({ _id: row._id }, { $set: { mailResult } });
    return toView({ ...row, mailResult });
  }

  /**
   * Row 12: only Ashish (DESIGN) moves a request on; Rejected needs a
   * reason. One audit row per change (old → new status).
   */
  async setStatus(
    id: string,
    input: { status: DesignChangeStatus; reason?: string | null },
    actor: { actorId: string | null; role: UserRole },
  ): Promise<DesignChangeView> {
    if (actor.role !== DESIGN_CHANGE_CLOSER) {
      throw new ForbiddenException(
        'Only Ashish (Design) moves a design-change request on',
      );
    }
    const reason = input.reason?.trim() || null;
    if (input.status === 'rejected' && !reason) {
      throw new BadRequestException('A rejection needs a reason');
    }
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException('Design-change request not found');
    }
    const row = await this.model.findById(id).lean<RequestRow>();
    if (!row) throw new NotFoundException('Design-change request not found');
    const from = row.status ?? 'submitted';
    if (!DESIGN_CHANGE_NEXT[from].includes(input.status)) {
      throw new ConflictException(
        `A ${from} request cannot move to ${input.status}`,
      );
    }
    const at = this.clock.now();
    const updated = await this.model
      .findOneAndUpdate(
        {
          _id: row._id,
          // Rows from before row 12 have no status (= submitted).
          status: from === 'submitted' ? { $in: ['submitted', null] } : from,
        },
        {
          $set: {
            status: input.status,
            statusReason: reason,
            statusBy:
              actor.actorId && Types.ObjectId.isValid(actor.actorId)
                ? new Types.ObjectId(actor.actorId)
                : null,
            statusAt: at,
          },
        },
        { new: true },
      )
      .lean<RequestRow>();
    if (!updated) {
      throw new ConflictException('The request changed; reload and retry');
    }
    await this.audit.record(
      {
        target: `design_change:${requestCode(row.requestNo)}`,
        before: { status: from },
        after: { status: input.status },
        reason,
      },
      { actorId: actor.actorId },
    );
    return toView(updated);
  }

  async list(page: { page: number; limit: number }): Promise<{
    data: DesignChangeView[];
    total: number;
    page: number;
    limit: number;
  }> {
    const [rows, total] = await Promise.all([
      this.model
        .find()
        .sort({ requestNo: -1 })
        .skip((page.page - 1) * page.limit)
        .limit(page.limit)
        .lean<RequestRow[]>(),
      this.model.countDocuments(),
    ]);
    return { data: rows.map(toView), total, ...page };
  }

  /** Next request number; retried when another writer took it. */
  private async insert(
    input: DesignChangeInput,
    actorId: string | null,
    proposerRole: string,
  ): Promise<RequestRow> {
    for (let attempt = 0; ; attempt += 1) {
      const last = await this.model
        .findOne({}, { requestNo: 1 })
        .sort({ requestNo: -1 })
        .lean<{ requestNo: number }>();
      try {
        const doc = await this.model.create({
          requestNo: (last?.requestNo ?? 0) + 1,
          gddDoc: input.gdd_doc,
          gddRule: input.gdd_rule,
          change: input.change,
          reason: input.reason,
          sourcePage: input.source_page ?? null,
          proposerId:
            actorId && Types.ObjectId.isValid(actorId)
              ? new Types.ObjectId(actorId)
              : null,
          proposerRole,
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

function toView(r: RequestRow): DesignChangeView {
  return {
    id: String(r._id),
    request_id: requestCode(r.requestNo),
    gdd_doc: r.gddDoc,
    gdd_rule: r.gddRule,
    change: r.change,
    reason: r.reason,
    source_page: r.sourcePage ?? null,
    proposer_id: r.proposerId ? String(r.proposerId) : null,
    proposer_role: r.proposerRole,
    mail_result: r.mailResult ?? null,
    created_at: (r.createdAt ?? new Date(0)).toISOString(),
    status: r.status ?? 'submitted',
    status_reason: r.statusReason ?? null,
    status_by: r.statusBy ? String(r.statusBy) : null,
    status_at: r.statusAt ? r.statusAt.toISOString() : null,
  };
}
