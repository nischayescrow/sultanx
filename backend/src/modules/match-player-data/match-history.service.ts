// import {
//   BadRequestException,
//   Injectable,
//   NotFoundException,
// } from '@nestjs/common';
// import { MatchHistoryRepository } from './repositories/match-history.repository';
// import {
//   DoNotFinishReason,
//   MatchHistory,
//   MatchHistoryDocument,
//   MatchStatus,
// } from './schemas/match-history.schema';
// import { CreateMatchHistoryDto } from './dto/create-match-history.dto';
// import { UpdateMatchHistoryDto } from './dto/update-match-history.dto';
// import { GamemodeService } from '../gamemode/gamemode.service';
// import { UserService } from '../user/user.service';
// import { Types } from 'mongoose';

// @Injectable()
// export class MatchHistoryService {
//   constructor(
//     private readonly matchHistoryRepo: MatchHistoryRepository,
//     private readonly gameModeService: GamemodeService,
//     private readonly userService: UserService,
//   ) {}

//   async findById(id: string) {
//     try {
//       const findMatch = await this.matchHistoryRepo.findById(id);

//       // console.log('findById', findMatch);

//       if (!findMatch) {
//         throw new NotFoundException('Match do not found!');
//       }

//       const data: Partial<MatchHistoryDocument> & { id: string } = {
//         id: findMatch.id,
//         room_id: findMatch.room_id,
//         game_mode: findMatch.game_mode,
//         map_id: findMatch.map_id,
//         players: findMatch.players,
//         status: findMatch.status,
//         started_at: findMatch.started_at,
//         ended_at: findMatch.ended_at,
//       };

//       return {
//         data,
//       };
//     } catch (error) {
//       console.log(error);
//       throw error;
//     }
//   }

//   async create(createMatchHistoryDto: CreateMatchHistoryDto) {
//     console.log('createMatchHistoryDto: ', createMatchHistoryDto);

//     try {
//       // Duplication match with same room id
//       const findmatch = await this.matchHistoryRepo.findByRoomId(
//         createMatchHistoryDto.room_id,
//       );

//       if (findmatch) {
//         throw new BadRequestException('Match with room id already exist!');
//       }

//       // Game mode validation
//       const findGameMode = await this.gameModeService.findById(
//         createMatchHistoryDto.game_mode,
//       );

//       if (!findGameMode || !findGameMode.data || !findGameMode.data.players) {
//         throw new NotFoundException('Game mode do not found!');
//       }

//       if (createMatchHistoryDto.players.length > findGameMode.data.players) {
//         throw new NotFoundException(
//           'Players no. is more then game mode required!',
//         );
//       } else if (
//         createMatchHistoryDto.players.length > findGameMode.data.players
//       ) {
//         throw new NotFoundException(
//           'Players no. is less then game mode required!',
//         );
//       }

//       // map_id validation go Headers....

//       let isMasterFound = false;

//       // players array validations
//       await Promise.all(
//         createMatchHistoryDto.players.map(async (pl) => {
//           const findPlayer = await this.userService.findById(pl.id);

//           if (!findPlayer) {
//             throw new NotFoundException('Players do not found!');
//           }

//           if (pl.is_master) {
//             if (isMasterFound) {
//               throw new BadRequestException('Multiple master players found!');
//             }
//             isMasterFound = true;
//           }

//           const dubPlayer = createMatchHistoryDto.players.filter(
//             (p) => p.id === pl.id,
//           );

//           if (dubPlayer.length > 1) {
//             throw new BadRequestException('There are Duplicated players!');
//           }

//           const dubPostions = createMatchHistoryDto.players.filter(
//             (p) => p.position === pl.position,
//           );

//           if (dubPostions.length > 1) {
//             throw new BadRequestException(
//               'Multiple players have same position!',
//             );
//           }

//           // car_id validation go here....
//         }),
//       );

//       await this.matchHistoryRepo.create(createMatchHistoryDto);

//       return {
//         message: 'Match created successfully',
//       };
//     } catch (error) {
//       console.log(error);
//       throw error;
//     }
//   }

//   async updateById(id: string, updateMatchHistoryDto: UpdateMatchHistoryDto) {
//     console.log('updateMatchHistoryDto: ', updateMatchHistoryDto);
//     try {
//       const findMatch = (await this.findById(id)) as { data: MatchHistory };

//       // Duplication match with same room id
//       if (updateMatchHistoryDto.room_id) {
//         const findmatchByRoom = await this.matchHistoryRepo.findByRoomId(
//           updateMatchHistoryDto.room_id,
//         );

//         if (findmatchByRoom) {
//           throw new BadRequestException('Match with room id already exist!');
//         }

//         findMatch.data.room_id = updateMatchHistoryDto.room_id;
//       }

//       // Game mode validation
//       if (updateMatchHistoryDto.game_mode) {
//         const findGameMode = await this.gameModeService.findById(
//           updateMatchHistoryDto.game_mode,
//         );

//         if (!findGameMode || !findGameMode.data || !findGameMode.data.players) {
//           throw new NotFoundException('Game mode do not found!');
//         }

//         if (updateMatchHistoryDto.players) {
//           if (
//             updateMatchHistoryDto.players.length > findGameMode.data.players
//           ) {
//             throw new NotFoundException(
//               'Players no. is more then game mode required!',
//             );
//           } else if (
//             updateMatchHistoryDto.players.length < findGameMode.data.players
//           ) {
//             throw new NotFoundException(
//               'Players no. is less then game mode required!',
//             );
//           }
//         }

//         findMatch.data.game_mode = new Types.ObjectId(
//           updateMatchHistoryDto.game_mode,
//         );
//       }

//       // map_id validation
//       if (updateMatchHistoryDto.map_id) {
//       }

//       // players validation
//       if (updateMatchHistoryDto.players) {
//         let isMsaterFound = false;
//         let playerPos: number[] = [];

//         for (let pl of updateMatchHistoryDto.players) {
//           const exist = findMatch.data.players.filter(
//             (p) => String(p.id) === pl.id,
//           );

//           if (!exist || exist.length <= 0) {
//             throw new BadRequestException(
//               'PLayer do not participated in match!',
//             );
//           }

//           const findPlayer = await this.userService.findById(pl.id);

//           if (!findPlayer) {
//             throw new NotFoundException('Players do not found!');
//           }

//           if (pl.is_master) {
//             if (isMsaterFound) {
//               throw new BadRequestException('Multiple master players found!');
//             }
//             isMsaterFound = true;
//           }

//           // car_id validation go Headers....

//           if (pl.position) {
//             const dubPosition: number[] = playerPos.filter(
//               (pos) => pos === pl.position,
//             );

//             if (dubPosition && dubPosition.length >= 1) {
//               throw new BadRequestException(
//                 'Players with same position found!',
//               );
//             } else {
//               playerPos.push(pl.position);
//             }
//           }
//         }

//         // Update players information in array
//         for (let pl of updateMatchHistoryDto.players) {
//           const findPlayerindex = findMatch.data.players.findIndex(
//             (p) => String(p.id) === pl.id,
//           ) as number;

//           if (pl.is_master !== undefined) {
//             if (pl.is_master === true) {
//               findMatch.data.players.map((p, inx) => {
//                 findMatch.data.players[inx].is_master = false;
//               });

//               findMatch.data.players[findPlayerindex].is_master = true;
//             } else {
//               if (findMatch.data.players[findPlayerindex].is_master) {
//                 const isThereMaster = updateMatchHistoryDto.players.filter(
//                   (p) => p.is_master && p.id !== pl.id,
//                 );

//                 if (!isThereMaster) {
//                   throw new BadRequestException(
//                     'There will be no master in match ater update, need new master!',
//                   );
//                 }
//               }
//             }

//             findMatch.data.players[findPlayerindex].is_master = pl.is_master;
//           }

//           if (
//             pl.position !== undefined &&
//             pl.position > findMatch.data.players.length
//           ) {
//             throw new BadRequestException('Invalid Player position!');
//           }

//           if (pl.finished !== undefined && !pl.finished && !pl.dnf_reason) {
//             throw new BadRequestException(
//               'If Player did not finished the race then need dnf_reason!',
//             );
//           }

//           if (
//             pl.dnf_reason !== undefined &&
//             pl.dnf_reason !== DoNotFinishReason.NONE
//           ) {
//             if (
//               pl.finished ||
//               findMatch.data.players[findPlayerindex].finished
//             ) {
//               throw new BadRequestException(
//                 'Player can have DNF reason if player has finished race!',
//               );
//             }
//           }

//           const { id, car_id, ...remainingData } = pl;

//           Object.assign(findMatch.data.players[findPlayerindex], remainingData);

//           if (car_id) {
//             // car validation go here

//             findMatch.data.players[findPlayerindex].car_id = new Types.ObjectId(
//               car_id,
//             );
//           }
//         }

//         // Check if players have duplicate positions
//         findMatch.data.players.map((pl) => {
//           const dubPlayer = findMatch.data.players.filter(
//             (p) => p.id === pl.id,
//           );

//           if (dubPlayer.length > 1) {
//             throw new BadRequestException('There are Duplicated players!');
//           }

//           const dubPostions = findMatch.data.players.filter(
//             (p) => p.position === pl.position,
//           );

//           if (dubPostions.length > 1) {
//             throw new BadRequestException(
//               'Multiple players have same position!',
//             );
//           }
//         });
//       }

//       if (
//         updateMatchHistoryDto.status !== undefined &&
//         updateMatchHistoryDto.status >= 0
//       ) {
//         findMatch.data.status = updateMatchHistoryDto.status;
//       }

//       if (updateMatchHistoryDto.started_at) {
//         findMatch.data.started_at = new Date(updateMatchHistoryDto.started_at);
//       }

//       if (updateMatchHistoryDto.ended_at) {
//         findMatch.data.ended_at = new Date(updateMatchHistoryDto.ended_at);
//       }

//       await this.matchHistoryRepo.update(id, {
//         room_id: findMatch.data.room_id,
//         game_mode: findMatch.data.game_mode,
//         map_id: findMatch.data.map_id,
//         players: findMatch.data.players,
//         status: findMatch.data.status,
//         started_at: findMatch.data.started_at,
//         ended_at: findMatch.data.ended_at,
//       });

//       return {
//         status: true,
//         message: 'Match history updated successfully',
//       };
//     } catch (error) {
//       console.log(error);
//       throw error;
//     }
//   }

//   async deleteById(id: string) {
//     try {
//       await this.findById(id);

//       // console.log('UpdateId: ', id);

//       await this.matchHistoryRepo.delete(id);

//       return {
//         message: 'Match deleted successfully',
//       };
//     } catch (error) {
//       console.log(error);
//       throw error;
//     }
//   }
// }
