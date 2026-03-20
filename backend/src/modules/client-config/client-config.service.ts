import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isObjectIdOrHexString, Model } from 'mongoose';
import { UpdateClientConfigDto } from './dto/update-config.dto';
import { CreateClientConfigDto } from './dto/create-config.dto';
import { InjectModel } from '@nestjs/mongoose';
import { ClientConfig } from './schemas/client-config.schema';
import { ClientConfigRepository } from './repositories/client-config.repository';
import { ClientConfigProj } from './types/client-config.type';

@Injectable()
export class ClientConfigService {
  constructor(private readonly clientConfigRepo: ClientConfigRepository) {}

  async findByVersion(version: string, all: boolean = false) {
    try {
      const findConfig = await this.clientConfigRepo.findByBuildVer(
        parseInt(version),
      );

      // console.log('findById', findConfig);

      if (!findConfig) {
        return {
          data: null,
        };
      }

      return {
        data: {
          id: findConfig.id,
          clientBuildVersion: findConfig.clientBuildVersion,
          updateRequired: findConfig.updateRequired,
          underMaintenance: findConfig.underMaintenance,
        },
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
