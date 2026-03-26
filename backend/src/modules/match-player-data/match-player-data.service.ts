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

  async create(
    user_id: string,
    createMatchPlayerDataDto: CreateMatchPlayerDataDto,
  ) {
    // console.log('createMatchPlayerDataDto: ', createMatchPlayerDataDto);

    try {
      const findUser = await this.userService.findById(user_id);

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
          (pl) => String(pl.user_id) === user_id,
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

      await this.matchPLayerDataRepo.create({
        user_id,
        ...createMatchPlayerDataDto,
      });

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
