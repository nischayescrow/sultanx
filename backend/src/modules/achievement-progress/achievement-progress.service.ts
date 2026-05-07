import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AchmtProgressRepository } from './repositories/achievement-progress.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateAchmtProgressDto,
  UpdateAchmtProgressDto,
} from './dto/achievement-progress.dto';
import { AchievementService } from '../achievement/achievement.service';
import { UserService } from '../user/user.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import { UserAchivementsType } from './types/achievement-progress.type';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { AchmtProgressDoc } from './schemas/achievement-progress.schema';

@Injectable()
export class AchievementProgressService {
  constructor(
    private readonly achmtProgressRepo: AchmtProgressRepository,
    private readonly achmtService: AchievementService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gamemodeService: GamemodeService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      //Get data from redis if exists
      const getDataFromRedis = await this.redis.get(
        `achievement-progress:${id}`,
      );

      if (getDataFromRedis) {
        const data: AchmtProgressDoc = JSON.parse(getDataFromRedis);
        return { data };
      }

      const findDoc = await this.achmtProgressRepo.findById(id);

      // Store data in redis for 4 hr
      await this.redis.set(
        `achievement-progress:${id}`,
        JSON.stringify(findDoc),
        'EX',
        4 * 60 * 60,
      );

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserAchmts(
    user_id: string,
    achievement_id?: string,
  ): Promise<{ data: UserAchivementsType[] }> {
    try {
      await this.userService.findById(user_id);

      if (!achievement_id) {
        //Get data from redis if exists
        const getDataFromRedis = await this.redis.get(
          `achievement-progress:user:${user_id}`,
        );

        if (getDataFromRedis) {
          const data: UserAchivementsType[] = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      let data: UserAchivementsType[] = [];

      let findDoc = await this.achmtProgressRepo.findByUserId(user_id);

      if (achievement_id) {
        await this.achmtService.findById(achievement_id);

        findDoc = findDoc.filter(
          (achv) => String(achv.achievement_id) === achievement_id,
        );
      }

      await Promise.all(
        findDoc.map(async (doc) => {
          const findAchmt = await this.achmtService.findById(
            String(doc.achievement_id),
          );
          const gameMode = await this.gamemodeService.findById(
            String(findAchmt.data.game_mode),
          );

          const isGameModeExist = data.findIndex(
            (mode) => mode.game_mode === gameMode.data.name,
          );

          if (isGameModeExist !== -1) {
            data[isGameModeExist].achievements.push({
              name: findAchmt.data.name,
              task: findAchmt.data.requiredTask,
              requireAmount: findAchmt.data.requiredAmount,
              progress: doc.progress,
              isCompleted: doc.progress === findAchmt.data.requiredAmount,
            });
          } else {
            data.push({
              game_mode: gameMode.data.name,
              achievements: [
                {
                  name: findAchmt.data.name,
                  task: findAchmt.data.requiredTask,
                  requireAmount: findAchmt.data.requiredAmount,
                  progress: doc.progress,
                  isCompleted: doc.progress === findAchmt.data.requiredAmount,
                },
              ],
            });
          }
        }),
      );

      data = data.map((doc) => {
        const sorted = doc.achievements.sort(
          (a, b) => a.requireAmount - b.requireAmount,
        );

        return {
          game_mode: doc.game_mode,
          achievements: sorted,
        };
      });

      // Store data in redis for 4 hr
      await this.redis.set(
        `achievement-progress:user:${user_id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    user_id: string,
    achievement_id?: string,
  ): Promise<{ data: AchmtProgressDoc[] }> {
    try {
      let findDoc = await this.achmtProgressRepo.findByUserId(user_id);

      if (achievement_id) {
        await this.achmtService.findById(achievement_id);

        findDoc = findDoc.filter(
          (achv) => String(achv.achievement_id) === achievement_id,
        );
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createAchmtProgressDto: CreateAchmtProgressDto) {
    try {
      const created = await this.achmtProgressRepo.create(
        createAchmtProgressDto,
      );

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async createUserAchievements(user_id: string) {
    const findAchmt = await this.achmtService.findAll();

    await Promise.all(
      findAchmt.data.map(async (achmt) => {
        await this.achmtProgressRepo.create({
          user_id,
          achievement_id: achmt.id ?? achmt._id,
        });
      }),
    );
  }

  async updateById(id: string, updateAchmtProgressDto: UpdateAchmtProgressDto) {
    try {
      const findAchmtProgress = await this.findById(id);
      const findAchmt = await this.achmtService.findById(
        String(findAchmtProgress.data.achievement_id),
      );

      if (updateAchmtProgressDto.user_id) {
        const findUser = await this.userService.findById(
          updateAchmtProgressDto.user_id,
        );

        if (!findUser || !findUser.data) {
          throw new NotFoundException('User do not found!');
        }
      }

      if (
        updateAchmtProgressDto.achievement_id &&
        updateAchmtProgressDto.achievement_id !==
          String(findAchmtProgress.data.achievement_id)
      ) {
        await this.achmtService.findById(updateAchmtProgressDto.achievement_id);
      }

      if (
        updateAchmtProgressDto.progress &&
        updateAchmtProgressDto.progress > findAchmt.data.requiredAmount
      ) {
        throw new BadRequestException(
          'Progress amount is more then max amount value!',
        );
      }

      const updated = await this.achmtProgressRepo.update(
        id,
        updateAchmtProgressDto,
      );

      // remove old data from redis
      await this.redis.del(`achievement-progress:${id}`);
      await this.redis.del(
        `achievement-progress:user:${findAchmtProgress.data.user_id}`,
      );

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findAchmtProgress = await this.findById(id);

      const deleted = await this.achmtProgressRepo.delete(id);

      // remove old data from redis
      await this.redis.del(`achievement-progress:${id}`);
      await this.redis.del(
        `achievement-progress:user:${findAchmtProgress.data.user_id}`,
      );

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seedAchievement() {
    const findUsers = await this.userService.findAll();

    if (!findUsers || !findUsers.data) {
      return;
    }

    const findAchmt = await this.achmtService.findAll();

    await Promise.all(
      findUsers.data.map(async (usr) => {
        await Promise.all(
          findAchmt.data.map(async (achmt) => {
            await this.achmtProgressRepo.create({
              user_id: usr.id,
              achievement_id: achmt.id,
            });
          }),
        );
      }),
    );

    return { ok: true };
  }
}
