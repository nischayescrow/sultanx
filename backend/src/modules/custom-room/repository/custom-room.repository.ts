import { MatchStatus } from '@/modules/match-history/schemas/match-history.schema';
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
import { isValidObjectId, Model, Types } from 'mongoose';
import { CustomRoomDocType } from '../types/custome-room.type';

@Injectable()
export class CustomeRoomRepository {
  constructor(
    @InjectModel(MatchPlayerData.name)
    private readonly matchPlayerDataModel: Model<MatchPlayerDataDocument>,
  ) {}

  async search(
    limit: number = 20,
    page: number = 0,
    text?: string,
    gameMode?: string,
    status?: MatchStatus,
    roomType?: RoomType,
    isPrivateRoom?: boolean,
    finished?: boolean,
    startDate?: Date,
    endDate?: Date,
  ): Promise<{ data: CustomRoomDocType[]; total: number }> {
    console.log(
      'limit',
      limit,
      ' page',
      page,
      ' text',
      text,
      ' gameMode',
      gameMode,
      ' status',
      status,
      ' roomType',
      roomType,
      ' isPrivateRoom',
      isPrivateRoom,
      ' finished',
      finished,
      ' startDate',
      startDate,
      ' endDate',
      endDate,
    );

    if (endDate) {
      const date = new Date(endDate);
      date.setHours(23, 59, 59, 999);

      endDate = date;
    }

    const skip = page * limit;

    const results = await this.matchPlayerDataModel.aggregate([
      {
        $match: {
          ...(text !== undefined &&
            isValidObjectId(text) && {
              $or: [
                { user_id: new Types.ObjectId(text) },
                { match_id: new Types.ObjectId(text) },
                { car_id: new Types.ObjectId(text) },
              ],
            }),
          ...(roomType !== undefined && {
            room_type: roomType,
          }),
          ...(finished !== undefined && {
            finished,
          }),
          ...(isPrivateRoom !== undefined && {
            isPrivateRoom,
          }),
        },
      },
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
          ...(status !== undefined && {
            'mt.status': status,
          }),
          ...(gameMode !== undefined &&
            isValidObjectId(gameMode) && {
              'mt.game_mode': new Types.ObjectId(gameMode),
            }),
          ...(startDate || endDate
            ? {
                'mt.started_at': {
                  ...(startDate && { $gte: new Date(startDate) }),
                  ...(endDate && {
                    $lte: new Date(
                      new Date(endDate).setUTCHours(23, 59, 59, 999),
                    ),
                  }),
                },
              }
            : {}),
        },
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
        $match: {
          ...(text !== undefined &&
            !isValidObjectId(text) && {
              $or: [
                { 'mt.room_id': { $regex: text, $options: 'i' } },
                { 'user.first_name': { $regex: text, $options: 'i' } },
                { 'user.last_name': { $regex: text, $options: 'i' } },
              ],
            }),
        },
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
        $sort: {
          createdAt: -1,
        },
      },
      {
        $facet: {
          data: [
            {
              $project: {
                _id: 0,
                id: '$_id',
                room_id: '$mt.room_id',
                game_mode_name: '$gameMode.name.en',
                room_status: '$mt.status',
                started_at: '$mt.started_at',
                ended_at: '$mt.ended_at',
                room_type: 1,
                isPrivateRoom: 1,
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
                createdAt: 1,
              },
            },

            {
              $skip: skip,
            },
            { $limit: limit },
          ],
          totalCount: [{ $count: 'count' }],
        },
      },
    ]);

    // console.log('results: ', results);

    return {
      total: results[0].totalCount[0]?.count ?? 0,
      data: results[0].data,
    };
  }
}
