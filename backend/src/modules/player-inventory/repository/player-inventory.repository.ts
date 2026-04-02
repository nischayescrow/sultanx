import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { CreatePlayerInventoryDto } from '../dto/create-player-inventory.dto';
import {
  PlayerInventory,
  PlayerInventoryDocument,
} from '../schema/player-inventory.schema';
import { UpdatePlayerInventoryDto } from '../dto/update-player-inventory.dto';

@Injectable()
export class PlayerInventoryRepository {
  constructor(
    @InjectModel(PlayerInventory.name)
    private playerInventoryModel: Model<PlayerInventoryDocument>,
  ) {}

  async create(
    data: CreatePlayerInventoryDto,
  ): Promise<PlayerInventoryDocument> {
    const playerInventory = new this.playerInventoryModel(data);
    return await playerInventory.save();
  }

  async findById(id: string): Promise<PlayerInventoryDocument | null> {
    const findInventory = await this.playerInventoryModel.findOne({ _id: id });

    return findInventory;
  }

  async findByUserId(user_id: string): Promise<PlayerInventoryDocument | null> {
    const findInventory = await this.playerInventoryModel.findOne({
      user_id,
    });

    return findInventory;
  }

  async findAll(): Promise<PlayerInventoryDocument[]> {
    return await this.playerInventoryModel.find({});
  }

  async update(
    id: string,
    data: UpdatePlayerInventoryDto,
  ): Promise<PlayerInventoryDocument | null> {
    const findInventory = await this.findById(id);

    if (!findInventory) {
      return null;
    }

    const updatedMatchHistory =
      await this.playerInventoryModel.findByIdAndUpdate(id, data, {
        returnDocument: 'after',
      });

    // console.log('updatedMatchHistory: ', updatedMatchHistory);

    return updatedMatchHistory;
  }

  async delete(id: string): Promise<PlayerInventoryDocument | null> {
    return await this.playerInventoryModel.findByIdAndDelete(id);
  }
}
