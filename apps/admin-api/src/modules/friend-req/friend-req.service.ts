import { Injectable } from '@nestjs/common';
import { FriendReqRepository } from './repositories/friend-req.repository';

@Injectable()
export class FriendReqService {
  constructor(private readonly friendReqRepo: FriendReqRepository) {}

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.friendReqRepo.deleteByUserId(userId.trim());
    return { status: true };
  }
}
