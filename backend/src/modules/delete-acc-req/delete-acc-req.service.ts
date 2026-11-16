import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DeleteAccReqRepository } from './repository/delete-acc-req.repository';
import {
  CreateDeleteAccReqDto,
  UpdateDeleteAccReqDto,
} from './dto/create-delete-acc-req.dto';
import { removeUndefined } from '@/utils/helperFunctions';
import { UserService } from '../user/user.service';
import { TasksService } from '../tasks/tasks.service';
import {
  DeleteAccReq,
  DeleteAccReqDocument,
} from './schema/delete-acc-req.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class DeleteAccReqService {
  constructor(
    private readonly delAccReqRepo: DeleteAccReqRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly tasksService: TasksService,
  ) {}

  /** Loads a deletion request by id or throws when missing. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq>> {
    try {
      const findDoc = await this.delAccReqRepo.findById(id, projection);

      if (!findDoc) {
        console.log('Request do not found!', id);
        throw new NotFoundException('Request do not found!');
      }

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Returns every deletion request row recorded for a user. */
  async findAllByUserId(
    user_id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq>[]> {
    try {
      const findDoc = await this.delAccReqRepo.findByUserId(
        user_id,
        projection,
      );

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Finds the user's open pending deletion request, if one exists. */
  async findPendingByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq> | null> {
    try {
      const findDoc = await this.delAccReqRepo.findPendingByUserId(
        userId,
        projection,
      );

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** PENDING or DELETING request for login cancel / in-progress checks. */
  async findOpenByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq> | null> {
    return await this.delAccReqRepo.findOpenByUserId(userId, projection);
  }

  /** Lists requests ready for the background job (pending/deleting and past scheduled delete time). */
  async findAllPendingReq(
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq>[]> {
    try {
      const findDoc = await this.delAccReqRepo.findAllPendingReq(projection);

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Creates a scheduled deletion request unless the user already has one pending. */
  async create(
    createDeleteAccReqDto: CreateDeleteAccReqDto,
  ): Promise<DeleteAccReqDocument> {
    try {
      try {
        const findReq = await this.findPendingByUserId(
          createDeleteAccReqDto.userId,
        );

        if (findReq) {
          throw new BadRequestException(
            'User already have pending request for account deletion!',
          );
        }
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }
      }

      const created = await this.delAccReqRepo.create(createDeleteAccReqDto);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Updates request fields after verifying the document exists. */
  async updateById(
    id: string,
    updateDeleteAccReqDto: UpdateDeleteAccReqDto,
  ): Promise<DeleteAccReqDocument> {
    try {
      await this.findById(id);

      updateDeleteAccReqDto = removeUndefined<UpdateDeleteAccReqDto>(
        updateDeleteAccReqDto,
      );

      const updated = await this.delAccReqRepo.update(
        id,
        updateDeleteAccReqDto,
      );

      if (!updated) {
        console.log('Error occurred while updating request!', id);
        throw new NotFoundException('Error occurred while updating request!');
      }

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes a deletion request document by id. */
  async deleteById(id: string): Promise<DeleteAccReqDocument> {
    try {
      await this.findById(id);

      const deleted = await this.delAccReqRepo.delete(id);

      if (!deleted) {
        console.log('Error occurred while deleting request!', id);
        throw new NotFoundException('Error occurred while deleting request!');
      }

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
