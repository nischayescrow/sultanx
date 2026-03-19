import { Injectable, NotFoundException } from '@nestjs/common';
import { UserService } from './user.service';
import { Types } from 'mongoose';

@Injectable()
export class RecentPlayerService {
  constructor(private readonly userService: UserService) {}

  async getRecentPlayer(user_id: string) {
    try {
      const findUser = await this.userService.findById(user_id);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      if (
        !findUser.data.recent_players ||
        findUser.data.recent_players.length <= 0
      ) {
        return {
          data: [],
        };
      }

      const data = await Promise.all(
        findUser.data.recent_players.map(async (ply) => {
          const findRecentPlayer = await this.userService.findById(String(ply));

          if (!findRecentPlayer || !findRecentPlayer.data) {
            throw new NotFoundException('Recent player do not found!');
          }

          return {
            id: findRecentPlayer.data.id,
            first_name: findRecentPlayer.data.first_name,
            last_name: findRecentPlayer.data.last_name,
            email: findRecentPlayer.data.email,
            picture: findRecentPlayer.data.picture,
          };
        }),
      );

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async addRecentPlayer(user_id: string, recent_players: string[]) {
    try {
      const findUser = await this.userService.findById(user_id);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      for (let ply of recent_players) {
        const findRecentPlayer = await this.userService.findById(ply);

        if (!findRecentPlayer || !findRecentPlayer.data) {
          throw new NotFoundException('Recent player do not found!');
        }
      }

      const filteredPlayers: string[] = recent_players.filter(
        (ply, inx, arr) => arr.indexOf(ply) === inx,
      );

      const newPlayers: Types.ObjectId[] = filteredPlayers.map(
        (ply) => new Types.ObjectId(ply),
      );

      for (let ply of recent_players) {
        const newPly = new Types.ObjectId(ply);

        if (
          findUser.data.recent_players &&
          findUser.data.recent_players.length > 0
        ) {
          const exist = findUser.data.recent_players.includes(newPly);

          if (!exist) {
            newPlayers.push(newPly);
          }
        } else {
          newPlayers.push(newPly);
        }
      }

      if (
        findUser.data.recent_players &&
        findUser.data.recent_players.length >= 0
      ) {
        let updatedPlayerArr = [...newPlayers, ...findUser.data.recent_players];

        if (updatedPlayerArr.length > 50) {
          updatedPlayerArr = updatedPlayerArr.slice(0, 51);
        }

        await this.userService.updateById(findUser.data.id, {
          recent_players: updatedPlayerArr,
        });
      }

      return {
        message: 'Recent players added successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async removeRecentPlayer(user_id: string, recent_players: string[]) {
    try {
      const findUser = await this.userService.findById(user_id);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      for (let ply of recent_players) {
        const findRecentPlayer = await this.userService.findById(ply);

        if (!findRecentPlayer || !findRecentPlayer.data) {
          throw new NotFoundException('Recent player do not found!');
        }
      }

      const filteredPlayers: string[] = recent_players.filter(
        (ply, inx, arr) => arr.indexOf(ply) === inx,
      );

      const newPlayers: Types.ObjectId[] = filteredPlayers.map(
        (ply) => new Types.ObjectId(ply),
      );

      if (
        findUser.data.recent_players &&
        findUser.data.recent_players.length >= 0
      ) {
        let updatedPlayerArr = [...findUser.data.recent_players];

        for (let ply of newPlayers) {
          const plyIndex = updatedPlayerArr.indexOf(ply);

          if (plyIndex > -1) {
            updatedPlayerArr.splice(plyIndex, 1);
          }
        }

        await this.userService.updateById(findUser.data.id, {
          recent_players: updatedPlayerArr,
        });
      }

      return {
        message: 'Recent players removed successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
