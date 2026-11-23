import { BadRequestException, Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '../../../types/common.type';
import { removeUndefined } from '../../../utils/helperFunctions';
import {
  ClientConfig,
  ClientConfigDocument,
} from '../schemas/client-config.schema';
import { ClientConfigPayload } from '../types/client-config.type';

interface ClientConfigListResult {
  data: MongoEntity<ClientConfig>[];
  total: number;
}

@Injectable()
export class ClientConfigRepository {
  constructor(
    @InjectModel(ClientConfig.name)
    private readonly clientConfigModel: Model<ClientConfigDocument>,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<ClientConfig>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid config id!');
    }

    const query = this.clientConfigModel.findById(id);
    if (projection) query.select(projection);

    const config = await query.lean();
    if (!config) throwNotFoundException('Client config not found!', id);

    return config;
  }

  async findByBuildVer(
    version: number,
  ): Promise<MongoEntity<ClientConfig> | null> {
    return this.clientConfigModel
      .findOne({ clientBuildVersion: version })
      .lean();
  }

  async findAll(limit = 10, page = 0): Promise<ClientConfigListResult> {
    const [data, total] = await Promise.all([
      this.clientConfigModel
        .find({})
        .sort({ createdAt: -1 })
        .limit(limit)
        .skip(page * limit)
        .lean(),
      this.clientConfigModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<ClientConfigListResult> {
    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const or: Record<string, unknown>[] = [
      {
        $expr: {
          $regexMatch: {
            input: { $toString: '$clientBuildVersion' },
            regex: escapedText,
            options: 'i',
          },
        },
      },
    ];

    if (isValidObjectId(text)) or.push({ _id: new Types.ObjectId(text) });

    const numericText = Number(text);
    if (Number.isInteger(numericText)) {
      or.push({ clientBuildVersion: numericText });
    }

    const filter = { $or: or };
    const [data, total] = await Promise.all([
      this.clientConfigModel
        .find(filter)
        .sort({ createdAt: -1 })
        .limit(limit)
        .skip(page * limit)
        .lean(),
      this.clientConfigModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async create(data: ClientConfigPayload): Promise<ClientConfigDocument> {
    try {
      return await new this.clientConfigModel(data).save();
    } catch (error: unknown) {
      this.handleDuplicate(error);
      throw error;
    }
  }

  async update(
    id: string,
    data: Partial<ClientConfigPayload>,
  ): Promise<MongoEntity<ClientConfig>> {
    try {
      const config = await this.clientConfigModel
        .findByIdAndUpdate(
          id,
          { $set: removeUndefined(data) },
          { returnDocument: 'after' },
        )
        .lean();

      if (!config) throwNotFoundException('Client config not found!', id);
      return config;
    } catch (error: unknown) {
      this.handleDuplicate(error);
      throw error;
    }
  }

  async deleteById(id: string): Promise<MongoEntity<ClientConfig>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid config id!');
    }

    const config = await this.clientConfigModel.findByIdAndDelete(id).lean();
    if (!config) throwNotFoundException('Client config not found!', id);

    return config;
  }

  private handleDuplicate(error: unknown): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      throw new BadRequestException(
        'Config with that build version already exists!',
      );
    }
  }
}
