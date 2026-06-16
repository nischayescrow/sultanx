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
import {
  DeleteAccReqDocument,
  DeleteAccReqStatus,
} from './schema/delete-acc-req.schema';

@Injectable()
export class DeleteAccReqService {
  constructor(
    private readonly delAccReqRepo: DeleteAccReqRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly tasksService: TasksService,
  ) {}

  async findById(id: string): Promise<DeleteAccReqDocument> {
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

  async findAllByUserId(user_id: string): Promise<DeleteAccReqDocument[]> {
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

      console.log('findDoc: ', findDoc);

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findPendingByUserId(
    user_id: string,
  ): Promise<DeleteAccReqDocument | null> {
    try {
      const isObjectId = isObjectIdOrHexString(user_id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid User id!');
      }

      const findUser = await this.userService.findById(user_id);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findDoc = await this.delAccReqRepo.findPendingByUserId(user_id);

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAllPendingReq(): Promise<DeleteAccReqDocument[]> {
    try {
      const findDoc = await this.delAccReqRepo.findAllPendingReq();

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(
    createDeleteAccReqDto: CreateDeleteAccReqDto,
  ): Promise<DeleteAccReqDocument> {
    try {
      const findReq = await this.findPendingByUserId(
        createDeleteAccReqDto.user_id,
      );

      if (findReq) {
        throw new BadRequestException(
          'User already have pending request for account deletion!',
        );
      }

      const created = await this.delAccReqRepo.create(createDeleteAccReqDto);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updateDeleteAccReqDto: UpdateDeleteAccReqDto,
  ): Promise<DeleteAccReqDocument> {
    try {
      await this.findById(id);

      updateDeleteAccReqDto = removeUndefined(updateDeleteAccReqDto);

      const updated = await this.delAccReqRepo.update(
        id,
        updateDeleteAccReqDto,
      );

      if (!updated) {
        throw new NotFoundException('Error occured while updating request!');
      }

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string): Promise<DeleteAccReqDocument> {
    try {
      await this.findById(id);

      const deleted = await this.delAccReqRepo.delete(id);

      if (!deleted) {
        throw new NotFoundException('Error occured while deleting request!');
      }

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
