import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  InventoryTrnx,
  InventoryTrnxDocument,
} from '../schemas/inventory-transaction.schema';
import {
  CreateInventoryTrxnDto,
  UpdateInventoryTrxnDto,
} from '../dto/inventory-transaction.dto';

@Injectable()
export class InventoryTrxnRepository {
  constructor(
    @InjectModel(InventoryTrnx.name)
    private inventoryTrxnModel: Model<InventoryTrnxDocument>,
  ) {}

  async create(data: CreateInventoryTrxnDto): Promise<InventoryTrnxDocument> {
    const doc = new this.inventoryTrxnModel(data);
    return await doc.save();
  }

  async findById(id: string): Promise<InventoryTrnxDocument> {
    const findDoc = await this.inventoryTrxnModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Reward transaction do not found!');
    }

    return findDoc;
  }

  async findByUserId(
    user_id: string,
    cycle_id?: string,
  ): Promise<InventoryTrnxDocument[]> {
    const query = cycle_id ? { user_id } : { user_id, cycle_id };

    const findDocs = await this.inventoryTrxnModel.find(query);

    if (!findDocs) {
      throw new BadRequestException('Reward transaction do not found!');
    }

    return findDocs;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: InventoryTrnxDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.inventoryTrxnModel.countDocuments({});

    const data = await this.inventoryTrxnModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: total,
    };
  }

  async update(
    id: string,
    data: UpdateInventoryTrxnDto,
  ): Promise<InventoryTrnxDocument> {
    const updated = await this.inventoryTrxnModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Achievement!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<InventoryTrnxDocument> {
    const deleted = await this.inventoryTrxnModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Achievement!',
      );
    }

    return deleted;
  }
}
