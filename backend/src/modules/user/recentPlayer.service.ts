import { Injectable, NotFoundException } from '@nestjs/common';
import { UserService } from './user.service';
import { Types } from 'mongoose';
import { UserRepository } from './repositories/user.repository';

@Injectable()
export class RecentPlayerService {
  constructor(
    private readonly userService: UserService,
    private readonly userRepo: UserRepository,
  ) {}

  // async addRecentPlayer(user_id: string, recent_players: string[]) {
  //   try {
  //     const findUser = await this.userService.findById(user_id);

  //     if (!findUser || !findUser.data) {
  //       throw new NotFoundException('User do not found!');
  //     }

  //     for (let ply of recent_players) {
  //       const findRecentPlayer = await this.userService.findById(ply);

  //       if (!findRecentPlayer || !findRecentPlayer.data) {
  //         throw new NotFoundException('Recent player do not found!');
  //       }
  //     }

  //     let filteredPlayers: string[] = recent_players.filter(
  //       (ply, inx, arr) => arr.indexOf(ply) === inx,
  //     );

  //     console.log('filteredPlayers: ', filteredPlayers);

  //     const recentPlayers = await this.userRepo.getRecentPlayers(
  //       findUser.data.id,
  //     );

  //     console.log('recentPlayers: ', recentPlayers);

  //     if (recentPlayers && recentPlayers.length >= 0) {
  //       const recentPlayerIds = recentPlayers.map((rcp) => rcp.id);

  //       console.log('recentPlayerIds: ', recentPlayerIds);

  //       if (recentPlayers.length >= 1) {
  //         console.log('newPlayers-1: ', filteredPlayers);

  //         filteredPlayers = filteredPlayers.filter(
  //           (ply) => !recentPlayerIds.includes(ply),
  //         );

  //         console.log('newPlayers-2: ', filteredPlayers);
  //       }

  //       let updatedPlayerArr: string[] | Types.ObjectId[] = [
  //         ...filteredPlayers,
  //         ...recentPlayerIds,
  //       ];

  //       updatedPlayerArr = updatedPlayerArr.map((pl) => new Types.ObjectId(pl));

  //       if (updatedPlayerArr.length > 50) {
  //         updatedPlayerArr = updatedPlayerArr.slice(0, 50);
  //       }

  //       const updated = await this.userService.updateById(findUser.data.id, {
  //         recent_players: updatedPlayerArr,
  //       });

  //       // console.log('updated: ', updated);
  //     } else {
  //       const updated = await this.userService.updateById(findUser.data.id, {
  //         recent_players: [],
  //       });

  //       // console.log('updated: ', updated);
  //     }

  //     return {
  //       message: 'Recent players added successfully',
  //     };
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }

  // async removeRecentPlayer(user_id: string, recent_players: string[]) {
  //   try {
  //     const findUser = await this.userService.findById(user_id);

  //     if (!findUser || !findUser.data) {
  //       throw new NotFoundException('User do not found!');
  //     }

  //     for (let ply of recent_players) {
  //       const findRecentPlayer = await this.userService.findById(ply);

  //       if (!findRecentPlayer || !findRecentPlayer.data) {
  //         throw new NotFoundException('Recent player do not found!');
  //       }
  //     }

  //     const filteredPlayers: string[] = recent_players.filter(
  //       (ply, inx, arr) => arr.indexOf(ply) === inx,
  //     );

  //     const recentPlayers = await this.userRepo.getRecentPlayers(
  //       findUser.data.id,
  //     );

  //     // console.log('recentPlayers: ', recentPlayers);

  //     if (recentPlayers && recentPlayers.length >= 0) {
  //       const recentPlayerIds = recentPlayers?.map((rcp) => rcp.id);

  //       // console.log('recentPlayerIds: ', recentPlayerIds);

  //       let updatedPlayerArr: string[] | Types.ObjectId[] = [
  //         ...recentPlayerIds,
  //       ];

  //       for (let ply of filteredPlayers) {
  //         const plyIndex = updatedPlayerArr.indexOf(ply);
  //         // console.log('loop: ', ply, plyIndex);

  //         if (plyIndex > -1) {
  //           updatedPlayerArr.splice(plyIndex, 1);
  //         }
  //       }

  //       updatedPlayerArr = updatedPlayerArr.map((pl) => new Types.ObjectId(pl));

  //       // console.log('updatedPlayerArr: ', updatedPlayerArr);

  //       await this.userService.updateById(findUser.data.id, {
  //         recent_players: updatedPlayerArr,
  //       });
  //     } else {
  //       const updated = await this.userService.updateById(findUser.data.id, {
  //         recent_players: [],
  //       });

  //       // console.log('updated: ', updated);

  //       return {
  //         status: 400,
  //         message: 'User do not have any recent players',
  //       };
  //     }

  //     return {
  //       message: 'Recent players removed successfully',
  //     };
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }

  // async getRecentPlayer(user_id: string) {
  //   try {
  //     const findUser = await this.userService.findById(user_id);

  //     if (!findUser || !findUser.data) {
  //       throw new NotFoundException('User do not found!');
  //     }

  //     const recentPlayers = await this.userRepo.getRecentPlayers(
  //       findUser.data.id,
  //     );

  //     // console.log('recentPlayers: ', recentPlayers);

  //     if (!recentPlayers || recentPlayers.length <= 0) {
  //       return {
  //         data: [],
  //       };
  //     }

  //     const data = await Promise.all(
  //       recentPlayers.map(async (ply) => {
  //         const findRecentPlayer = await this.userService.findById(ply.id);

  //         if (!findRecentPlayer || !findRecentPlayer.data) {
  //           throw new NotFoundException('Recent player do not found!');
  //         }

  //         return {
  //           id: findRecentPlayer.data.id,
  //           first_name: findRecentPlayer.data.first_name,
  //           last_name: findRecentPlayer.data.last_name,
  //           email: findRecentPlayer.data.email,
  //           picture: findRecentPlayer.data.picture,
  //         };
  //       }),
  //     );

  //     return {
  //       data,
  //     };

  //     // const removed = await this.removeRecentPlayer(findUser.data.id, [
  //     //   '69a044dbf6d4952f45ab154e',
  //     //   '69a044dbf6d4952f45ab154f',
  //     //   '69a044dbf6d4952f45ab154e',
  //     //   '69a044dbf6d4952f45ab154f',
  //     //   '69a044dbf6d4952f45ab154d',
  //     // ]);

  //     // return { removed };

  //     // <============== Add Recent players ==============>
  //     // const added = await this.addRecentPlayer(findUser.data.id, [
  //     //   '69a044dbf6d4952f45ab154d',
  //     //   '69a044dbf6d4952f45ab154e',
  //     //   '69a044dbf6d4952f45ab154f',
  //     // ]);

  //     // return {
  //     //   added,
  //     // };
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }
}
