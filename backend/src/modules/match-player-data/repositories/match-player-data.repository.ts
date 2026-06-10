import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { UserService } from '@/modules/user/user.service';
import {
  MatchPlayerData,
  MatchPlayerDataDocument,
} from '../schemas/match-players-data.schema';
import { CreateMatchPlayerDataDto } from '../dto/create-match-player-data.dto';
import { UpdateMatchPlayerDataDto } from '../dto/update-match-player-data.dto';
import { RoomType } from '@/modules/match-history/schemas/match-history.schema';

@Injectable()
export class MatchPlayerDataRepository {
  constructor(
    @InjectModel(MatchPlayerData.name)
    private readonly matchPlayerDataModel: Model<MatchPlayerDataDocument>,
  ) {}

  async create(
    data: CreateMatchPlayerDataDto & { user_id: string },
  ): Promise<MatchPlayerDataDocument> {
    const matchPlayer = new this.matchPlayerDataModel(data);
    return await matchPlayer.save();
  }

  async findById(id: string): Promise<MatchPlayerDataDocument | null> {
    const findPlayer = await this.matchPlayerDataModel.findOne({ _id: id });

    return findPlayer;
  }

  async findByUserId(
    user_id: string,
    room_type: RoomType = RoomType.ONLINE_ROOM,
    game_mode_id: string,
    limit: number = 50,
    page: number = 1,
    all: boolean = false,
  ): Promise<{ total: number; data: MatchPlayerDataDocument[] }> {
    if (all) {
      const totalMatches = await this.matchPlayerDataModel.countDocuments({});

      const findPlayer = await this.matchPlayerDataModel
        .find({})
        .sort({ createdAt: -1 });

      return {
        total: totalMatches,
        data: findPlayer,
      };
    } else {
      console.log('data: ', user_id, room_type, game_mode_id);
      const skip = (page - 1) * limit;

      const results = await this.matchPlayerDataModel.aggregate([
        {
          $lookup: {
            from: 'match-history',
            localField: 'match_id',
            foreignField: '_id',
            as: 'mt',
          },
        },
        {
          $unwind: '$mt',
        },
        {
          $match: {
            user_id: new Types.ObjectId(user_id),
            'mt.room_type': room_type,
            'mt.game_mode': new Types.ObjectId(game_mode_id),
          },
        },
        {
          $sort: {
            createdAt: -1,
          },
        },
        {
          $skip: skip,
        },
        { $limit: limit },
      ]);

      // console.log('results: ', results);

      return {
        total: results.length,
        data: results,
      };
    }
  }

  async findByUserIdAll(user_id: string): Promise<MatchPlayerDataDocument[]> {
    try {
      const findQuery = {
        user_id,
      };

      const findMatchs = await this.matchPlayerDataModel
        .find(findQuery)
        .sort({ createdAt: -1 });

      return findMatchs;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserIdAndMatchId(
    user_id: string,
    match_id: string,
  ): Promise<MatchPlayerDataDocument | null> {
    const findPlayerData = await this.matchPlayerDataModel.findOne({
      user_id,
      match_id,
    });

    return findPlayerData;
  }

  async findByMatchId(id: string): Promise<MatchPlayerDataDocument[] | null> {
    const findPlayer = await this.matchPlayerDataModel.find({
      match_id: id,
    });

    return findPlayer;
  }

  async findAll(): Promise<MatchPlayerDataDocument[]> {
    return await this.matchPlayerDataModel.find({});
  }

  async update(
    id: string,
    data: Partial<UpdateMatchPlayerDataDto>,
  ): Promise<MatchPlayerDataDocument | null> {
    const findPlayer = await this.findById(id);

    if (!findPlayer) {
      throw new NotFoundException('User do not found!');
    }

    const updatedPlayer = await this.matchPlayerDataModel.findByIdAndUpdate(
      id,
      data,
      {
        returnDocument: 'after',
      },
    );

    // console.log('updatedPlayer: ', updatedPlayer);

    return updatedPlayer;
  }

  async delete(id: string): Promise<MatchPlayerDataDocument | null> {
    return await this.matchPlayerDataModel.findByIdAndDelete(id);
  }
}
