import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  AssetData,
  AssetDataDocument,
  AssetType,
} from '../schemas/assetData.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { localizeFields } from '@/modules/localization/localization.service';
import { Language } from '@/modules/game-setting/schemas/game-setting.schema';

@Injectable()
export class AssetDataRepository {
  constructor(
    @InjectModel(AssetData.name)
    private assetDataModel: Model<AssetDataDocument>,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>> {
    const query = this.assetDataModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Asset data do not found!', id);
      throw new NotFoundException('Asset data do not found!');
    }

    return findDoc;
  }

  async findByTypeAndId(
    assetType: AssetType,
    assetId: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<AssetData>> {
    const query = this.assetDataModel.findOne({ assetType, assetId });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Asset data do not found!', { assetType, assetId });
      throw new NotFoundException('Asset data do not found!');
    }

    return findDoc;
  }
}
