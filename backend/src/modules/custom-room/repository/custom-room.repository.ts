import {
  MatchPlayerData,
  MatchPlayerDataDocument,
  RoomType,
} from '@/modules/match-player-data/schemas/match-players-data.schema';
import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

@Injectable()
export class CustomeRoomRepository {
  constructor(
    @InjectModel(MatchPlayerData.name)
    private readonly matchPlayerDataModel: Model<MatchPlayerDataDocument>,
  ) {}

  async findAll(
    limit: number = 100,
    page: number = 0,
  ): Promise<{ data: MatchPlayerDataDocument[]; total: number }> {
    const skip = page * limit;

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
        $lookup: {
          from: 'users',
          localField: 'user_id',
          foreignField: '_id',
          as: 'user',
        },
      },
      {
        $unwind: '$user',
      },
      {
        $lookup: {
          from: 'gameModes',
          localField: 'mt.game_mode',
          foreignField: '_id',
          as: 'gameMode',
        },
      },
      {
        $unwind: {
          path: '$gameMode',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $project: {
          _id: 0,
          room_id: '$mt.room_id',
          game_mode_name: '$gameMode.name.en',
          room_status: '$mt.status',
          started_at: '$mt.started_at',
          ended_at: '$mt.ended_at',
          user_id: 1,
          first_name: '$user.first_name',
          last_name: '$user.last_name',
          match_id: 1,
          is_master: 1,
          car_id: 1,
          position: 1,
          stayTop2: 1,
          photoSnaps: 1,
          microChlWon: 1,
          finished: 1,
          finish_time_ms: 1,
          finishedAt: 1,
          dnf_reason: 1,
          xp: 1,
          coins: 1,
          drift_score: 1,
          top_speed: 1,
          nitro_usage: 1,
          crashes: 1,
          room_type: 1,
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

    console.log('results: ', results);

    return {
      total: results.length,
      data: results,
    };
  }

  async search(
    limit: number,
    page: number,
  ): Promise<{ data: MatchPlayerDataDocument[]; total: number }> {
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
          //   user_id: new Types.ObjectId(user_id),
          //   room_type: Number(room_type),
          //   'mt.game_mode': new Types.ObjectId(game_mode_id),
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

    console.log('results: ', results);

    return {
      total: results.length,
      data: results,
    };
  }
}
