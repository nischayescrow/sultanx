import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ClientConfig,
  ClientConfigDocument,
} from '../schemas/client-config.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class ClientConfigRepository {
  private readonly logger = new Logger(ClientConfigRepository.name);

  constructor(
    @InjectModel(ClientConfig.name)
    private clientConfigModel: Model<ClientConfigDocument>,
  ) {}

  /** Loads the config document matching clientBuildVersion or throws 404. */
  async findByBuildVer(
    version: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<ClientConfig>> {
    const query = this.clientConfigModel.findOne({
      clientBuildVersion: version,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      this.logger.warn(`Client config not found for version=${version}`);
      throw new NotFoundException('Client config not found!');
    }

    return findDoc;
  }
}
