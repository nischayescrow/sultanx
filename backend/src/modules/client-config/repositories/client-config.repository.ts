import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  ClientConfig,
  ClientConfigDocument,
} from '../schemas/client-config.schema';

@Injectable()
export class ClientConfigRepository {
  constructor(
    @InjectModel(ClientConfig.name)
    private clientConfigModel: Model<ClientConfigDocument>,
  ) {}
  async findByBuildVer(version: number): Promise<ClientConfigDocument | null> {
    return this.clientConfigModel.findOne({ clientBuildVersion: version });
  }
}
