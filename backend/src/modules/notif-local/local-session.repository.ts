import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PlaySession,
  type PlaySessionDocument,
} from '@/modules/play-session/schemas/play-session.schema';

/** Read-only view of `play_sessions` for NT-001 / NT-002 (BF17). */
@Injectable()
export class LocalSessionRepository {
  constructor(
    @InjectModel(PlaySession.name)
    private readonly model: Model<PlaySessionDocument>,
  ) {}

  /** Session starts since `since` and the last activity of the Captain. */
  async activity(
    userId: string,
    since: Date,
  ): Promise<{ starts: Date[]; lastSeenAt: Date | null }> {
    const rows = await this.model
      .find(
        { userId: new Types.ObjectId(userId), startedAt: { $gte: since } },
        { startedAt: 1, lastSeenAt: 1 },
      )
      .sort({ startedAt: -1 })
      .limit(500)
      .lean<{ startedAt: Date; lastSeenAt: Date }[]>();
    let lastSeenAt: Date | null = null;
    for (const r of rows) {
      if (!lastSeenAt || r.lastSeenAt > lastSeenAt) lastSeenAt = r.lastSeenAt;
    }
    return { starts: rows.map((r) => r.startedAt), lastSeenAt };
  }
}
