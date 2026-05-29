import { BadRequestException, Injectable } from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { InventoryTrxnRepository } from './repositories/inventory-transaction.repository';
import {
  CreateInventoryTrxnDto,
  UpdateInventoryTrxnDto,
} from './dto/inventory-transaction.dto';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class InventoryTransactionService {
  constructor(private readonly inventoryTrxnRepo: InventoryTrxnRepository) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      const findDoc = await this.inventoryTrxnRepo.findById(id);

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createInventoryTrxnDto: CreateInventoryTrxnDto) {
    try {
      const created = await this.inventoryTrxnRepo.create(
        createInventoryTrxnDto,
      );

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateInventoryTrxnDto: UpdateInventoryTrxnDto) {
    try {
      await this.findById(id);

      updateInventoryTrxnDto = removeUndefined(updateInventoryTrxnDto);

      const updated = await this.inventoryTrxnRepo.update(
        id,
        updateInventoryTrxnDto,
      );

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      await this.findById(id);

      const deleted = await this.inventoryTrxnRepo.delete(id);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
