import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  FindByUserRoomType,
  MatchPlayerData,
  MatchPlayerDataDocument,
} from '../schemas/match-players-data.schema';
import { UpdateMatchPlayerDataDto } from '../dto/create-match-player-data.dto';
import { MatchDataPayloadType } from '../types/match-player-data.types';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class MatchPlayerDataRepository {
  constructor(
    @InjectModel(MatchPlayerData.name)
    private readonly matchPlayerDataModel: Model<MatchPlayerDataDocument>,
  ) {}

  async create(
    data: Partial<MatchDataPayloadType>,
  ): Promise<MatchPlayerDataDocument> {
    const matchPlayer = new this.matchPlayerDataModel(data);
    return await matchPlayer.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>> {
    const query = this.matchPlayerDataModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Match data do not found!', id);
      throw new NotFoundException('Match data do not found!');
    }

    return findDoc;
  }

  // async findByUserId(
  //   user_id: string,
  //   room_type: RoomType = RoomType.ONLINE_ROOM,
  //   game_mode_id: string,
  //   limit: number = 50,
  //   page: number = 1,
  //   all: boolean = false,
  //   projection?: MongoProjection,
  // ): Promise<{ total: number; data: MongoEntity<MatchPlayerData>[] }> {
  //   if (all) {
  //     const totalMatches = await this.matchPlayerDataModel.countDocuments({});

  //     const query = this.matchPlayerDataModel.find({}).sort({ createdAt: -1 });

  //     if (projection) {
  //       query.select(projection);
  //     }

  //     const findDoc = await query.lean();

  //     return {
  //       total: totalMatches,
  //       data: findDoc,
  //     };
  //   } else {
  //     const skip = (page - 1) * limit;

  //     const results = await this.matchPlayerDataModel.aggregate([
  //       {
  //         $lookup: {
  //           from: 'match-history',
  //           localField: 'matchId',
  //           foreignField: '_id',
  //           as: 'mt',
  //         },
  //       },
  //       {
  //         $unwind: '$mt',
  //       },
  //       {
  //         $match: {
  //           userId: new Types.ObjectId(user_id),
  //           roomType: Number(room_type),
  //           'mt.gameMode': new Types.ObjectId(game_mode_id),
  //         },
  //       },
  //       {
  //         $sort: {
  //           createdAt: -1,
  //         },
  //       },
  //       {
  //         $skip: skip,
  //       },
  //       { $limit: limit },
  //     ]);

  //     // console.log('results: ', results);

  //     return {
  //       total: results.length,
  //       data: results,
  //     };
  //   }
  // }

  async findByUserId(
    user_id: string,
    room_type: FindByUserRoomType = FindByUserRoomType.ONLINE,
    game_mode_id: string,
    limit: number = 50,
    page: number = 1,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<{ total: number; data: MongoEntity<MatchPlayerData>[] }> {
    if (all) {
      const totalMatches = await this.matchPlayerDataModel.countDocuments({});

      const query = this.matchPlayerDataModel.find({}).sort({ createdAt: -1 });

      if (projection) {
        query.select(projection);
      }

      const findDoc = await query.lean();

      return {
        total: totalMatches,
        data: findDoc,
      };
    } else {
      const skip = (page - 1) * limit;

      const [result] = await this.matchPlayerDataModel.aggregate([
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
            userId: new Types.ObjectId(user_id),
            roomType: Number(room_type),
            'mt.gameMode': new Types.ObjectId(game_mode_id),
          },
        },
        {
          $facet: {
            data: [
              { $sort: { createdAt: -1 } },
              { $skip: skip },
              { $limit: limit },
            ],
            totalCount: [{ $count: 'count' }],
          },
        },
      ]);

      const results = result?.data ?? [];
      const total = result?.totalCount?.[0]?.count ?? 0;

      return {
        total,
        data: results,
      };
    }
  }

  async findByUserIdAll(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    try {
      const query = this.matchPlayerDataModel
        .find({ userId })
        .sort({ createdAt: -1 });

      if (projection) {
        query.select(projection);
      }

      const findDoc = await query.lean();

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserIdAndModeId(
    userId: string,
    gameMode: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    try {
      const result = await this.matchPlayerDataModel.aggregate([
        {
          $match: {
            userId: new Types.ObjectId(userId),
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
        { $match: { 'mt.gameMode': new Types.ObjectId(gameMode) } },
        {
          $sort: { createdAt: -1 },
        },
        {
          $project: !projection
            ? { mt: 0 }
            : {
                mt: 0,
                ...projection,
              },
        },
      ]);

      return result;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserIdAndMatchId(
    userId: string,
    matchId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>> {
    const query = this.matchPlayerDataModel
      .findOne({
        userId,
        matchId,
      })
      .sort({ createdAt: -1 });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Match data do not found!', { userId, matchId });
      throw new NotFoundException('Match data do not found!');
    }

    return findDoc;
  }

  async findByMatchId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    const query = this.matchPlayerDataModel.find({
      matchId: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    return findDocs;
  }

  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    const query = this.matchPlayerDataModel.find({});

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    return findDocs;
  }

  async update(
    id: string,
    data: Partial<UpdateMatchPlayerDataDto>,
  ): Promise<MatchPlayerDataDocument> {
    const updatedPlayer = await this.matchPlayerDataModel.findByIdAndUpdate(
      id,
      data,
      {
        returnDocument: 'after',
      },
    );

    if (!updatedPlayer) {
      throw new InternalServerErrorException(
        'Error occured while updating Match data ',
      );
    }

    return updatedPlayer;
  }

  async delete(id: string): Promise<MatchPlayerDataDocument> {
    const deleted = await this.matchPlayerDataModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while updating Match data ',
      );
    }

    return deleted;
  }

  async deleteByUserId(userId: string) {
    return await this.matchPlayerDataModel.deleteMany({
      userId,
    });
  }

  async countByUserId(userId: string): Promise<number> {
    return this.matchPlayerDataModel.countDocuments({
      userId: new Types.ObjectId(userId),
    });
  }

  async findUserMatchStats(
    userId: string,
    gameMode: string,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    return this.matchPlayerDataModel.aggregate([
      {
        $match: {
          userId: new Types.ObjectId(userId),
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
      { $match: { 'mt.gameMode': new Types.ObjectId(gameMode) } },
      {
        $project: {
          _id: 1,
          matchId: '$mt._id',
          position: 1,
        },
      },
    ]);
  }
}
