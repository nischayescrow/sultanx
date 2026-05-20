import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  RecentPlayer,
  RecentPlayerDocument,
} from '../schemas/recent-player.schema';
import { CreateRecentPlayerDto } from '../dto/create-recent-player.dto';
import { UpdateRecentPlayerDto } from '../dto/update-recent-player.dto';
import { toDotNotation } from '@/utils/helperFunctions';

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
  ): Promise<{ data: RecentPlayerDocument[] }> {
    const findPlayers = await this.recentPlayerModel
      .find({
        $or: [{ user_id }, { recent_player_id: user_id }],
      })
      .limit(50)
      .sort({ createdAt: -1 });

    return {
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
