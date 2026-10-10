import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Language, MongoEntity } from '@/types/common.type';
import {
  NotificationTemplate,
  NotificationTemplateDocument,
  TemplateStatus,
} from '../schemas/notification-template.schema';

export type TemplateWrite = {
  ntId: string;
  variant: string;
  locale: Language;
  version: number;
  title: string;
  body: string;
  cta: string;
  deepLink: string | null;
  imageUrl: string | null;
  tone: string | null;
  createdBy: string;
};

@Injectable()
export class NotificationTemplateRepository {
  constructor(
    @InjectModel(NotificationTemplate.name)
    private readonly templateModel: Model<NotificationTemplateDocument>,
  ) {}

  async create(
    data: TemplateWrite,
  ): Promise<MongoEntity<NotificationTemplate>> {
    try {
      const created = await this.templateModel.create({
        ...data,
        createdBy: new Types.ObjectId(data.createdBy),
        status: TemplateStatus.DRAFT,
      });
      return created.toObject();
    } catch (error: any) {
      if (error?.code === 11000) {
        throw new ConflictException('This template version already exists');
      }
      throw error;
    }
  }

  async findById(
    id: string,
  ): Promise<MongoEntity<NotificationTemplate> | null> {
    return this.templateModel.findById(id).lean();
  }

  async findLatest(
    ntId: string,
    variant: string,
    locale: Language,
  ): Promise<MongoEntity<NotificationTemplate> | null> {
    return this.templateModel
      .findOne({ ntId, variant, locale })
      .sort({ version: -1, _id: -1 })
      .lean();
  }

  async listVersions(
    ntId: string,
    variant: string,
    locale: Language,
  ): Promise<MongoEntity<NotificationTemplate>[]> {
    return this.templateModel
      .find({ ntId, variant, locale })
      .sort({ version: -1, _id: -1 })
      .lean();
  }

  async listAllLatest(): Promise<MongoEntity<NotificationTemplate>[]> {
    return this.templateModel.aggregate([
      { $sort: { version: -1, _id: -1 } },
      {
        $group: {
          _id: { ntId: '$ntId', variant: '$variant', locale: '$locale' },
          doc: { $first: '$$ROOT' },
        },
      },
      { $replaceRoot: { newRoot: '$doc' } },
      { $sort: { ntId: 1, variant: 1, locale: 1 } },
    ]);
  }

  async searchLatest(
    filter: Record<string, unknown>,
    limit: number,
    page: number,
  ): Promise<{ data: MongoEntity<NotificationTemplate>[]; total: number }> {
    const grouped = await this.templateModel.aggregate<{
      data: MongoEntity<NotificationTemplate>[];
      total: { count: number }[];
    }>([
      { $sort: { version: -1, _id: -1 } },
      {
        $group: {
          _id: { ntId: '$ntId', variant: '$variant', locale: '$locale' },
          doc: { $first: '$$ROOT' },
        },
      },
      { $replaceRoot: { newRoot: '$doc' } },
      ...(Object.keys(filter).length ? [{ $match: filter }] : []),
      { $sort: { ntId: 1, variant: 1, locale: 1 } },
      {
        $facet: {
          data: [{ $skip: page * limit }, { $limit: limit }],
          total: [{ $count: 'count' }],
        },
      },
    ]);

    const bucket = grouped[0];
    return {
      data: bucket?.data ?? [],
      total: bucket?.total?.[0]?.count ?? 0,
    };
  }

  async setStatus(
    id: string,
    status: TemplateStatus,
  ): Promise<MongoEntity<NotificationTemplate> | null> {
    return this.templateModel
      .findByIdAndUpdate(id, { status }, { returnDocument: 'after' })
      .lean();
  }
}
