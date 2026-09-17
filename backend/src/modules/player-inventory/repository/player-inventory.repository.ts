import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, UpdateQuery } from 'mongoose';
import { CreatePlayerInventoryDto } from '../dto/create-player-inventory.dto';
import {
  PlayerInventory,
  PlayerInventoryDocument,
} from '../schema/player-inventory.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class PlayerInventoryRepository {
  constructor(
    @InjectModel(PlayerInventory.name)
    private playerInventoryModel: Model<PlayerInventoryDocument>,
  ) {}

  /** Persists a new player inventory document. */
  async create(
    data: CreatePlayerInventoryDto,
  ): Promise<PlayerInventoryDocument> {
    const playerInventory = new this.playerInventoryModel(data);
    return await playerInventory.save();
  }

  /** Loads inventory by Mongo document id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerInventory>> {
    const query = this.playerInventoryModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Player inventory do not found!', id);
      throw new NotFoundException('Player inventory do not found!');
    }

    return findDoc;
  }

  /** Loads the single inventory row for a user id. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerInventory>> {
    const query = this.playerInventoryModel.findOne({
      userId,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Player inventory do not found!', userId);
      throw new NotFoundException('Player inventory do not found!');
    }

    return findDoc;
  }

  /** Bulk fetch for friend lists and batch equip snapshots. */
  async findByUserIds(
    userIds: string[],
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerInventory>[]> {
    if (userIds.length === 0) return [];

    const query = this.playerInventoryModel.find({
      userId: { $in: userIds },
    });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Applies Mongo updates (supports dot paths for slot equips). */
  async update(
    id: string,
    data: UpdateQuery<PlayerInventoryDocument>,
  ): Promise<PlayerInventoryDocument> {
    const updated = await this.playerInventoryModel.findByIdAndUpdate(
      id,
      data,
      {
        returnDocument: 'after',
      },
    );

    if (!updated) {
      console.log('Error occured while updating Player inventory!', id);
      throw new NotFoundException(
        'Error occured while updating Player inventory!',
      );
    }

    return updated;
  }

  /** Deletes all inventory documents for a user. */
  async deleteByUserId(userId: string) {
    return await this.playerInventoryModel.deleteMany({
      userId,
    });
  }
}
