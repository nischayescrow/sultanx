import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  UserNameHistory,
  UserNameHistoryDocument,
} from '../schemas/user-name-history.schema';

@Injectable()
export class UserNameHistoryRepository {
  constructor(
    @InjectModel(UserNameHistory.name)
    private readonly model: Model<UserNameHistoryDocument>,
  ) {}

  /** Whether `name` was ever used by a player (any player but `exceptUserId`). */
  async isReserved(name: string, exceptUserId?: string): Promise<boolean> {
    const filter: Record<string, unknown> = { name };
    if (exceptUserId && Types.ObjectId.isValid(exceptUserId)) {
      filter.userId = { $ne: new Types.ObjectId(exceptUserId) };
    }
    return (await this.model.exists(filter)) !== null;
  }

  /** Keeps a name a player is leaving (rename). */
  async record(userId: string, name: string, at: Date): Promise<void> {
    await this.model.create([
      { userId: new Types.ObjectId(userId), name, changedAt: at },
    ]);
  }
}
