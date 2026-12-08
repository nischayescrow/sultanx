import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { UserService } from '../user/user.service';
import {
  CreateDeleteAccReqDto,
  UpdateDeleteAccReqDto,
} from './dto/create-delete-acc-req.dto';
import { DeleteAccReqRepository } from './repositories/delete-acc-req.repository';
import {
  DeleteAccReq,
  DeleteAccReqStatus,
} from './schemas/delete-acc-req.schema';
import {
  DeleteAccReqDoc,
  DeleteAccReqFindAllResType,
  DeleteAccReqFindByUserIdResType,
  DeleteAccReqFullDoc,
  DeleteAccReqPayload,
} from './types/delete-acc-req.type';

@Injectable()
export class DeleteAccReqService {
  constructor(
    private readonly deleteAccReqRepo: DeleteAccReqRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async findById(id: string): Promise<{ data: DeleteAccReqFullDoc }> {
    const request = await this.deleteAccReqRepo.findById(id.trim());

    // The user is gone once a deletion request completes, so don't require it.
    return { data: await this.toDocument(request, false) };
  }

  async findByUserId(userId: string): Promise<DeleteAccReqFindByUserIdResType> {
    const requests = await this.deleteAccReqRepo.findByUserId(userId.trim());

    return {
      data: await Promise.all(
        requests.map((request) => this.toDocument(request, false)),
      ),
    };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<DeleteAccReqFindAllResType> {
    const requests = await this.deleteAccReqRepo.findAll(limit, page, all);

    return {
      data: await Promise.all(
        requests.data.map((request) => this.toDocument(request, false)),
      ),
      total: requests.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<DeleteAccReqFindAllResType> {
    const requests = await this.deleteAccReqRepo.search(
      text.trim(),
      limit,
      page,
    );

    return {
      data: await Promise.all(
        requests.data.map((request) => this.toDocument(request, false)),
      ),
      total: requests.total,
      page,
      limit,
    };
  }

  async create(dto: CreateDeleteAccReqDto) {
    const normalizedUserId = dto.userId.trim();
    await this.assertUserExists(normalizedUserId);

    const pendingRequest =
      await this.deleteAccReqRepo.findPendingByUserId(normalizedUserId);

    if (pendingRequest) {
      throw new BadRequestException(
        'User already has a pending account deletion request!',
      );
    }

    const payload: DeleteAccReqPayload = {
      userId: new Types.ObjectId(normalizedUserId),
      deleteAt: dto.deleteAt,
      requestedAt: dto.requestedAt ?? new Date(),
      status: dto.status ?? DeleteAccReqStatus.PENDING,
      deletedAt: dto.deletedAt,
      cancelledAt: dto.cancelledAt,
    };

    await this.deleteAccReqRepo.create(payload);

    return { message: 'Account deletion request created successfully' };
  }

  async updateById(id: string, dto: UpdateDeleteAccReqDto) {
    const requestId = id.trim();
    const current = await this.deleteAccReqRepo.findById(requestId);
    const payload: Partial<DeleteAccReqPayload> = {};

    if (dto.userId !== undefined) {
      await this.assertUserExists(dto.userId);
      payload.userId = new Types.ObjectId(dto.userId.trim());
    }

    if (dto.deleteAt !== undefined) {
      payload.deleteAt = dto.deleteAt;
    }

    if (dto.requestedAt !== undefined) {
      payload.requestedAt = dto.requestedAt;
    }

    if (dto.status !== undefined) {
      payload.status = dto.status;
    }

    if (dto.deletedAt !== undefined) {
      payload.deletedAt = dto.deletedAt;
    }

    if (dto.cancelledAt !== undefined) {
      payload.cancelledAt = dto.cancelledAt;
    }

    if (dto.status === DeleteAccReqStatus.PENDING) {
      const targetUserId = dto.userId?.trim() ?? String(current.userId);
      const pendingRequest =
        await this.deleteAccReqRepo.findPendingByUserId(targetUserId);

      if (pendingRequest && String(pendingRequest._id) !== requestId) {
        throw new BadRequestException(
          'User already has a pending account deletion request!',
        );
      }
    }

    await this.deleteAccReqRepo.update(requestId, payload);

    return { message: 'Account deletion request updated successfully' };
  }

  async deleteById(id: string) {
    const requestId = id.trim();
    await this.deleteAccReqRepo.findById(requestId);
    await this.deleteAccReqRepo.deleteById(requestId);

    return { message: 'Account deletion request deleted successfully' };
  }

  /**
   * Admin "Delete account": a request due now, which DriftGame's deletion job
   * (`UserTaskService`, every 60 s) picks up: sign-out + socket disconnect,
   * block, then `deleteUserAllData`. A pending request is moved to now; one the
   * game is already deleting is left as it is.
   */
  async queueImmediatePurge(
    userId: string,
    boardUnhide: boolean,
  ): Promise<{ id: string; alreadyDeleting: boolean }> {
    const now = new Date();
    const open = await this.deleteAccReqRepo.findOpenByUserId(userId);

    if (open?.status === DeleteAccReqStatus.DELETING) {
      return { id: String(open._id), alreadyDeleting: true };
    }

    if (open) {
      // Keep a value an earlier admin delete already fixed: by now the player is
      // blocked, so recomputing would wrongly turn `true` into `false`.
      await this.deleteAccReqRepo.update(String(open._id), {
        deleteAt: now,
        boardUnhide: open.boardUnhide ?? boardUnhide,
      });
      return { id: String(open._id), alreadyDeleting: false };
    }

    const created = await this.deleteAccReqRepo.create({
      userId: new Types.ObjectId(userId),
      status: DeleteAccReqStatus.PENDING,
      requestedAt: now,
      deleteAt: now,
      boardUnhide,
    });
    return { id: String(created._id), alreadyDeleting: false };
  }

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.deleteAccReqRepo.deleteByUserId(userId.trim());
    return { status: true };
  }

  private async toDocument(
    request: MongoEntity<DeleteAccReq>,
    requireUser: boolean,
  ): Promise<DeleteAccReqDoc> {
    const userName = await this.getUserName(
      String(request.userId),
      requireUser,
    );

    return {
      id: String(request._id),
      userId: String(request.userId),
      userName,
      status: request.status,
      requestedAt: request.requestedAt,
      deleteAt: request.deleteAt,
      deletedAt: request.deletedAt ?? null,
      cancelledAt: request.cancelledAt ?? null,
    };
  }

  private async getUserName(
    userId: string,
    requireUser: boolean,
  ): Promise<string> {
    try {
      const user = await this.userService.findById(userId);

      if (!user?.data) {
        if (requireUser) {
          throwNotFoundException('User not found!', userId);
        }
        return 'Unknown user';
      }

      return this.formatUserName(user.data.firstName, user.data.lastName);
    } catch (error) {
      if (requireUser) {
        throw error;
      }
      return 'Unknown user';
    }
  }

  private formatUserName(
    firstName?: string | null,
    lastName?: string | null,
  ): string {
    return (firstName ?? '') + (lastName ? ` ${lastName}` : '');
  }

  private async assertUserExists(userId: string): Promise<void> {
    const user = await this.userService.findById(userId.trim());

    if (!user?.data) {
      throwNotFoundException('User not found!', userId);
    }
  }
}
