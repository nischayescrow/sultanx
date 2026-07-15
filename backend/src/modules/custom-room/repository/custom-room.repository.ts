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
                { userId: new Types.ObjectId(text) },
                { matchId: new Types.ObjectId(text) },
                { carId: new Types.ObjectId(text) },
              ],
            }),
          ...(roomType !== undefined && {
            roomType,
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
          localField: 'matchId',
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
              'mt.gameMode': new Types.ObjectId(gameMode),
            }),
          ...(startDate || endDate
            ? {
                'mt.startedAt': {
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
          localField: 'userId',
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
                { 'mt.roomId': { $regex: text, $options: 'i' } },
                { 'user.firstName': { $regex: text, $options: 'i' } },
                { 'user.lastName': { $regex: text, $options: 'i' } },
              ],
            }),
        },
      },
      {
        $lookup: {
          from: 'gameModes',
          localField: 'mt.gameMode',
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
                roomId: '$mt.roomId',
                gameModeName: '$gameMode.name.en',
                roomStatus: '$mt.status',
                startedAt: '$mt.startedAt',
                endedAt: '$mt.endedAt',
                roomType: 1,
                isPrivateRoom: 1,
                userId: 1,
                firstName: '$user.firstName',
                lastName: '$user.lastName',
                matchId: 1,
                isMaster: 1,
                carId: 1,
                position: 1,
                stayTop2: 1,
                photoSnaps: 1,
                microChlWon: 1,
                finished: 1,
                finishTimeSec: 1,
                dnfReason: 1,
                xp: 1,
                coins: 1,
                driftScore: 1,
                topSpeed: 1,
                nitroUsage: 1,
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
