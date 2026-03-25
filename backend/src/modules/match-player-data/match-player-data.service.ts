import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GamemodeService } from '../gamemode/gamemode.service';
import { UserService } from '../user/user.service';
import { isObjectIdOrHexString, Types } from 'mongoose';
import {
  DoNotFinishReason,
  MatchPlayerDataDocument,
} from './schemas/match-players-data.schema';
import { CreateMatchPlayerDataDto } from './dto/create-match-player-data.dto';
import { UpdateMatchPlayerDataDto } from './dto/update-match-player-data.dto';
import { MatchPlayerDataRepository } from './repositories/match-player-data.repository';
import { MatchHistoryService } from '../match-history/match-history.service';

@Injectable()
export class MatchPlayerDataService {
  constructor(
    private readonly matchPLayerDataRepo: MatchPlayerDataRepository,
    private readonly gameModeService: GamemodeService,
    private readonly userService: UserService,
    private readonly matchHistoryService: MatchHistoryService,
  ) {}

  async findById(id: string) {
    try {
      const findPlayer = await this.matchPLayerDataRepo.findById(id);

      // console.log('findById', findMatch);

      if (!findPlayer) {
        throw new NotFoundException('Player data do not found!');
      }

      const data: Partial<MatchPlayerDataDocument> & { id: string } = {
        id: findPlayer.id,
        user_id: findPlayer.user_id,
        match_id: findPlayer.match_id,
        is_master: findPlayer.is_master,
        car_id: findPlayer.car_id,
        position: findPlayer.position,
        finished: findPlayer.finished,
        finish_time_ms: findPlayer.finish_time_ms,
        dnf_reason: findPlayer.dnf_reason,
        xp: findPlayer.xp,
        coins: findPlayer.coins,
        drift_score: findPlayer.drift_score,
        top_speed: findPlayer.top_speed,
        nitro_usage: findPlayer.nitro_usage,
        crashes: findPlayer.crashes,
        createdAt: findPlayer.createdAt,
        updatedAt: findPlayer.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(id: string) {
    try {
      const findMatchs = await this.matchPLayerDataRepo.findByUserId(id);

      // console.log('findById', findMatch);

      if (!findMatchs || findMatchs.length <= 0) {
        throw new NotFoundException('Players data do not found!');
      }

      let data: Partial<MatchPlayerDataDocument> & { id: string }[] = [];

      data = findMatchs.map((pl) => ({
        id: pl.id,
        user_id: pl.user_id,
        match_id: pl.match_id,
        is_master: pl.is_master,
        car_id: pl.car_id,
        position: pl.position,
        finished: pl.finished,
        finish_time_ms: pl.finish_time_ms,
        dnf_reason: pl.dnf_reason,
        xp: pl.xp,
        coins: pl.coins,
        drift_score: pl.drift_score,
        top_speed: pl.top_speed,
        nitro_usage: pl.nitro_usage,
        crashes: pl.crashes,
        createdAt: pl.createdAt,
        updatedAt: pl.updatedAt,
      }));

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByMatchId(match_id: string, user_id: string | undefined) {
    try {
      let findPlayers:
        | MatchPlayerDataDocument
        | null
        | MatchPlayerDataDocument[] = [];

      if (user_id) {
        if (!isObjectIdOrHexString(user_id)) {
          throw new BadRequestException('Invalid user id!');
        }

        findPlayers = await this.matchPLayerDataRepo.findByUserIdAndMatchId(
          user_id,
          match_id,
        );

        if (!findPlayers) {
          throw new NotFoundException('Player data do not found!');
        }

        const data: Partial<MatchPlayerDataDocument> & { id: string } = {
          id: findPlayers.id,
          user_id: findPlayers.user_id,
          match_id: findPlayers.match_id,
          is_master: findPlayers.is_master,
          car_id: findPlayers.car_id,
          position: findPlayers.position,
          finished: findPlayers.finished,
          finish_time_ms: findPlayers.finish_time_ms,
          dnf_reason: findPlayers.dnf_reason,
          xp: findPlayers.xp,
          coins: findPlayers.coins,
          drift_score: findPlayers.drift_score,
          top_speed: findPlayers.top_speed,
          nitro_usage: findPlayers.nitro_usage,
          crashes: findPlayers.crashes,
          createdAt: findPlayers.createdAt,
          updatedAt: findPlayers.updatedAt,
        };

        return {
          data,
        };
      } else {
        findPlayers = await this.matchPLayerDataRepo.findByMatchId(match_id);

        if (!findPlayers || findPlayers.length <= 0) {
          throw new NotFoundException('Players data do not found!');
        }

        let data: Partial<MatchPlayerDataDocument> & { id: string }[] = [];

        data = findPlayers.map((pl) => ({
          id: pl.id,
          user_id: pl.user_id,
          match_id: pl.match_id,
          is_master: pl.is_master,
          car_id: pl.car_id,
          position: pl.position,
          finished: pl.finished,
          finish_time_ms: pl.finish_time_ms,
          dnf_reason: pl.dnf_reason,
          xp: pl.xp,
          coins: pl.coins,
          drift_score: pl.drift_score,
          top_speed: pl.top_speed,
          nitro_usage: pl.nitro_usage,
          crashes: pl.crashes,
          createdAt: pl.createdAt,
          updatedAt: pl.updatedAt,
        }));

        return {
          data,
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createMatchPlayerDataDto: CreateMatchPlayerDataDto) {
    console.log('createMatchPlayerDataDto: ', createMatchPlayerDataDto);

    try {
      const findUser = await this.userService.findById(
        createMatchPlayerDataDto.user_id,
      );

      if (!findUser) {
        throw new NotFoundException('User do not found!');
      }

      const findMatch = await this.matchHistoryService.findById(
        createMatchPlayerDataDto.match_id,
      );

      if (!findMatch) {
        throw new NotFoundException('Match do not found!');
      }

      const findPlayers = await this.matchPLayerDataRepo.findByMatchId(
        createMatchPlayerDataDto.match_id,
      );

      if (findPlayers && findPlayers.length > 0) {
        const dupPLayer = findPlayers.filter(
          (pl) => String(pl.user_id) === createMatchPlayerDataDto.user_id,
        );

        if (dupPLayer && dupPLayer.length > 0) {
          throw new BadRequestException('Player data for match already exist!');
        }

        const dupPosition = findPlayers.some(
          (pl) => pl.position === createMatchPlayerDataDto.position,
        );

        if (dupPosition) {
          throw new BadRequestException(
            'Player can not have same position in match!',
          );
        }
      }

      if (createMatchPlayerDataDto.is_master) {
        const isMasterExist =
          findPlayers && findPlayers.filter((pl) => pl.is_master === true);

        if (isMasterExist && isMasterExist.length > 0) {
          throw new BadRequestException('Master already exist in match!');
        }
      }

      if (
        !createMatchPlayerDataDto.finished &&
        createMatchPlayerDataDto.dnf_reason === DoNotFinishReason.NONE
      ) {
        throw new BadRequestException(
          'If player has not finished the race then must have dnf_reason!',
        );
      }

      await this.matchPLayerDataRepo.create(createMatchPlayerDataDto);

      return {
        message: 'Player data added successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updateMatchHistoryDto: UpdateMatchPlayerDataDto,
  ) {
    delete updateMatchHistoryDto.user_id;
    delete updateMatchHistoryDto.match_id;

    try {
      const findPlayerData = await this.findById(id);

      if (!findPlayerData) {
        throw new NotFoundException('Players data do not found!');
      }

      const findPlayers = await this.matchPLayerDataRepo.findByMatchId(
        String(findPlayerData.data.match_id),
      );

      if (
        findPlayers &&
        findPlayers.length > 0 &&
        updateMatchHistoryDto.position !== undefined
      ) {
        const dupPosition = findPlayers.some(
          (pl) => pl.position === updateMatchHistoryDto.position,
        );

        if (dupPosition) {
          throw new BadRequestException(
            'Player can not have same position in match!',
          );
        }
      }

      if (
        updateMatchHistoryDto.dnf_reason !== undefined &&
        updateMatchHistoryDto.finished !== false &&
        findPlayerData.data.finished
      ) {
        throw new BadRequestException(
          'Player have finished as true so he cannot have dnf_reason!',
        );
      }

      await this.matchPLayerDataRepo.update(id, updateMatchHistoryDto);

      return {
        status: true,
        message: 'Player data updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      await this.findById(id);

      // console.log('UpdateId: ', id);

      await this.matchPLayerDataRepo.delete(id);

      return {
        message: 'Player data deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}

//   async create(createMatchHistoryDto: CreateMatchPlayerDataDto) {
//     console.log('createMatchHistoryDto: ', createMatchHistoryDto);

//     try {
//       // Duplication match with same room id
//       const findmatch = await this.matchPLayerDataRepo.findByRoomId(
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

//       await this.matchPLayerDataRepo.create(createMatchHistoryDto);

//       return {
//         message: 'Match created successfully',
//       };
//     } catch (error) {
//       console.log(error);
//       throw error;
//     }
//   }

//   async updateById(id: string, updateMatchHistoryDto: UpdateMatchPlayerDataDto) {
//     console.log('updateMatchHistoryDto: ', updateMatchHistoryDto);
//     try {
//       const findMatch = (await this.findById(id)) as { data: MatchHistory };

//       // Duplication match with same room id
//       if (updateMatchHistoryDto.room_id) {
//         const findmatchByRoom = await this.matchPLayerDataRepo.findByRoomId(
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

//       await this.matchPLayerDataRepo.update(id, {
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
