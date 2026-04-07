import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { UserService } from 'src/modules/user/user.service';
import {
  RecentPlayer,
  RecentPlayerDocument,
} from '../schemas/recent-player.schema';
import { CreateRecentPlayerDto } from '../dto/create-recent-player.dto';
import { UpdateRecentPlayerDto } from '../dto/update-recent-player.dto';
import { toDotNotation } from 'src/utils/helperFunctions';

@Injectable()
export class RecentPlayerRepository {
  constructor(
    @InjectModel(RecentPlayer.name)
    private readonly recentPlayerModel: Model<RecentPlayerDocument>,
  ) {}

  async create(
    data: CreateRecentPlayerDto & { user_id: string },
  ): Promise<RecentPlayerDocument> {
    const recentPlayer = new this.recentPlayerModel(data);
    return await recentPlayer.save();
  }

  async findById(id: string): Promise<RecentPlayerDocument | null> {
    const findPlayer = await this.recentPlayerModel.findOne({ _id: id });

    return findPlayer;
  }

  async findAllRecentPlayers(
    user_id: string,
    limit: number = 10,
    page: number = 1,
  ): Promise<{ total: number; data: RecentPlayerDocument[] }> {
    const skip = (page - 1) * limit;

    const totalPlayers = await this.recentPlayerModel.countDocuments({
      user_id,
    });

    const findPlayers = await this.recentPlayerModel
      .find({
        $or: [{ user_id }, { recent_player_id: user_id }],
      })
      .limit(limit)
      .skip(skip)
      .sort({ createdAt: -1 });

    return {
      total: totalPlayers,
      data: findPlayers,
    };
  }

  async findByRecentPlayerId(
    user_id: string,
    recent_player_id: string,
  ): Promise<RecentPlayerDocument | null> {
    const findPlayer = await this.recentPlayerModel.findOne({
      $or: [
        { user_id, recent_player_id },
        { user_id: recent_player_id, recent_player_id: user_id },
      ],
    });

    return findPlayer;
  }

  async update(
    id: string,
    data: UpdateRecentPlayerDto,
  ): Promise<RecentPlayerDocument | null> {
    const findPlayer = await this.findById(id);

    if (!findPlayer) {
      throw new NotFoundException('User do not found!');
    }

    const dotUpdate = toDotNotation(data);

    const updatedPlayer = await this.recentPlayerModel.findByIdAndUpdate(
      id,
      { $set: dotUpdate },
      {
        returnDocument: 'after',
      },
    );

    // console.log('updatedPlayer: ', updatedPlayer);

    return updatedPlayer;
  }

  async delete(id: string): Promise<RecentPlayerDocument | null> {
    return await this.recentPlayerModel.findByIdAndDelete(id);
  }
}
