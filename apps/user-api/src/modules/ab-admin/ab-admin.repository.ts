import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type { MongoEntity } from '@/types/common.type';
import {
  AbApproval,
  AbAutostopRule,
  AbDecision,
  AbExperimentSpec,
  AbRollout,
  AbVariantNote,
} from './schemas/ab-admin.schemas';
import { AB_AUTOSTOP_DEFAULTS } from './ab-admin.defaults';

export type AbSpecRow = MongoEntity<AbExperimentSpec>;
export type AbDecisionRow = MongoEntity<AbDecision>;
export type AbVariantRow = MongoEntity<AbVariantNote>;
export type AbAutostopRow = MongoEntity<AbAutostopRule>;

/** The M26 A/B governance collections (never the `ab` config key). */
@Injectable()
export class AbAdminRepository {
  constructor(
    @InjectModel(AbExperimentSpec.name)
    private readonly specs: Model<AbExperimentSpec>,
    @InjectModel(AbVariantNote.name)
    private readonly variants: Model<AbVariantNote>,
    @InjectModel(AbDecision.name)
    private readonly decisions: Model<AbDecision>,
    @InjectModel(AbAutostopRule.name)
    private readonly rules: Model<AbAutostopRule>,
  ) {}

  spec(expId: string): Promise<AbSpecRow | null> {
    return this.specs.findOne({ expId }).lean<AbSpecRow>();
  }

  allSpecs(): Promise<AbSpecRow[]> {
    return this.specs.find().lean<AbSpecRow[]>();
  }

  /** Upserts the spec fields; approvals are cleared (a changed spec is re-reviewed). */
  saveSpec(
    expId: string,
    fields: Partial<AbExperimentSpec>,
    by: Types.ObjectId | null,
    clearApprovals: boolean,
  ): Promise<AbSpecRow> {
    return this.specs
      .findOneAndUpdate(
        { expId },
        {
          $set: {
            ...fields,
            updatedBy: by,
            ...(clearApprovals ? { approvals: [] } : {}),
          },
          $setOnInsert: { expId },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      )
      .lean<AbSpecRow>()
      .orFail();
  }

  /** Replaces this reviewer's verdict (one per reviewer). */
  async addApproval(expId: string, approval: AbApproval): Promise<AbSpecRow> {
    await this.specs.updateOne(
      { expId },
      { $pull: { approvals: { by: approval.by } } },
    );
    return this.specs
      .findOneAndUpdate(
        { expId },
        { $push: { approvals: approval } },
        { returnDocument: 'after' },
      )
      .lean<AbSpecRow>()
      .orFail();
  }

  /**
   * BF34a #15: opens a review round (submitter + time) unless one is open
   * already. Conditional, so every replica hearing the change may call it.
   */
  async markSubmitted(
    expId: string,
    by: Types.ObjectId | null,
    at: Date,
    version: number,
  ): Promise<void> {
    await this.specs.updateOne(
      { expId, submittedOpen: { $ne: true } },
      {
        $set: {
          submittedBy: by,
          submittedAt: at,
          submittedVersion: version,
          submittedOpen: true,
        },
      },
    );
  }

  /** BF34a #15: back in draft, so the next review is a new round. */
  async closeSubmission(expId: string): Promise<void> {
    await this.specs.updateOne(
      { expId, submittedOpen: true },
      { $set: { submittedOpen: false } },
    );
  }

  /**
   * BF34a #15 Rollout Control: stores the new state only when the stored
   * one is still `expected` (null = none yet), so two clicks cannot both
   * step. Null when it changed meanwhile.
   */
  saveRollout(
    expId: string,
    expected: { stepPct: number; status: string } | null,
    rollout: AbRollout,
  ): Promise<AbSpecRow | null> {
    const filter: Record<string, unknown> = expected
      ? {
          expId,
          'rollout.stepPct': expected.stepPct,
          'rollout.status': expected.status,
        }
      : { expId, rollout: null };
    return this.specs
      .findOneAndUpdate(
        filter,
        { $set: { rollout } },
        {
          returnDocument: 'after',
        },
      )
      .lean<AbSpecRow>();
  }

  variantNotes(expId?: string): Promise<AbVariantRow[]> {
    return this.variants.find(expId ? { expId } : {}).lean<AbVariantRow[]>();
  }

  async saveVariantNotes(
    expId: string,
    notes: Array<{ id: string; name: string; notes: string }>,
  ): Promise<void> {
    await this.variants.deleteMany({
      expId,
      variantId: { $nin: notes.map((n) => n.id) },
    });
    for (const n of notes) {
      await this.variants.updateOne(
        { expId, variantId: n.id },
        { $set: { name: n.name, notes: n.notes } },
        { upsert: true },
      );
    }
  }

  decision(expId: string): Promise<AbDecisionRow | null> {
    return this.decisions.findOne({ expId }).lean<AbDecisionRow>();
  }

  allDecisions(search?: string): Promise<AbDecisionRow[]> {
    const q = search?.trim();
    return this.decisions
      .find(q ? { $text: { $search: q } } : {})
      .sort({ decidedAt: -1 })
      .limit(500)
      .lean<AbDecisionRow[]>();
  }

  /** One row per experiment (Data Model PK exp_id); a second log is refused upstream. */
  async insertDecision(row: AbDecision): Promise<AbDecisionRow> {
    const doc = await this.decisions.create(row);
    return doc.toObject();
  }

  /** The auto-stop rules; the GDD sheet until the first edit (reads never write). */
  async autostopRules(): Promise<AbAutostopRow[]> {
    const rows = await this.rules
      .find()
      .sort({ order: 1 })
      .lean<AbAutostopRow[]>();
    if (rows.length) return rows;
    return AB_AUTOSTOP_DEFAULTS.map(
      (r, order) => ({ ...r, order, updatedBy: null }) as AbAutostopRow,
    );
  }

  /** Edits one rule; the GDD rows are stored on the first edit. */
  async updateAutostopRule(
    ruleId: string,
    fields: { threshold: string; action: string },
    by: Types.ObjectId | null,
  ): Promise<AbAutostopRow | null> {
    await this.rules.bulkWrite(
      AB_AUTOSTOP_DEFAULTS.map((r, order) => ({
        updateOne: {
          filter: { ruleId: r.ruleId },
          update: { $setOnInsert: { ...r, order } },
          upsert: true,
        },
      })),
    );
    return this.rules
      .findOneAndUpdate(
        { ruleId },
        { $set: { ...fields, updatedBy: by } },
        { returnDocument: 'after' },
      )
      .lean<AbAutostopRow>();
  }
}
