import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { DeleteAccReqRepository } from './repository/delete-acc-req.repository';
import {
  CreateDeleteAccReqDto,
  UpdateDeleteAccReqDto,
} from './dto/create-delete-acc-req.dto';
import { removeUndefined } from '@/utils/helperFunctions';
import { UserService } from '../user/user.service';
import { TasksService } from '../tasks/tasks.service';
import { DeleteAccReqStatus } from './schema/delete-acc-req.schema';

@Injectable()
export class DeleteAccReqService {
  constructor(
    private readonly delAccReqRepo: DeleteAccReqRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly tasksService: TasksService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid delete request document id!');
      }

      const findDoc = await this.delAccReqRepo.findById(id);

      if (!findDoc) {
        throw new NotFoundException('Request do not found!');
      }

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(user_id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid User id!');
      }

      const findUser = await this.userService.findById(user_id);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findDoc = await this.delAccReqRepo.findByUserId(user_id);

      if (!findDoc) {
        throw new NotFoundException('Request do not found!');
      }

      console.log('findDoc: ', findDoc);

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createDeleteAccReqDto: CreateDeleteAccReqDto) {
    try {
      try {
        const findReq = await this.findByUserId(createDeleteAccReqDto.user_id);

        if (findReq !== undefined) {
          throw new BadRequestException(
            'User already requested for account deletion!',
          );
        }
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          console.log(error);
          throw error;
        }
      }

      const created = await this.delAccReqRepo.create(createDeleteAccReqDto);

      //add cron job after 24 hour to deleted user all data!!
      // const deleteAccTime = new Date(Date.now() + 86400000);
      const deleteAccTime = new Date(Date.now() + 60000);

      const cronJobCreated = this.tasksService.createCronJob(
        `delete-acc-req-${created.user_id}`,
        deleteAccTime,
        async () => this.userService.deleteUserAllData(String(created.user_id)),
      );

      if (!cronJobCreated) {
        throw new InternalServerErrorException(
          'Error occured while added cron job for account deletion!!',
        );
      }

      console.log('User account deletion cron job added!!');

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateDeleteAccReqDto: UpdateDeleteAccReqDto) {
    try {
      const reqDoc = await this.findById(id);

      updateDeleteAccReqDto = removeUndefined(updateDeleteAccReqDto);

      const updated = await this.delAccReqRepo.update(
        id,
        updateDeleteAccReqDto,
      );

      if (
        updateDeleteAccReqDto.status !== undefined &&
        updateDeleteAccReqDto.status !== DeleteAccReqStatus.PENDING
      ) {
        // stop cron job
        const job = this.tasksService.getCronJobStatus(
          `delete-acc-req-${reqDoc.user_id}`,
        );

        if (job.exists) {
          this.tasksService.deleteCronJob(`delete-acc-req-${reqDoc.user_id}`);

          console.log('User account deletion cron job deleted!!');
        }
      }

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const reqDoc = await this.findById(id);

      // stop cron job
      const job = this.tasksService.getCronJobStatus(
        `delete-acc-req-${reqDoc.user_id}`,
      );

      if (job.exists) {
        const deleted = await this.delAccReqRepo.delete(id);

        this.tasksService.deleteCronJob(`delete-acc-req-${reqDoc.user_id}`);

        return deleted;
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
