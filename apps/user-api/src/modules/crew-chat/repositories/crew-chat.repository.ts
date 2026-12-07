import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  CrewChatEvent,
  CrewChatKind,
  CrewChatMessage,
  CrewChatMessageDocument,
} from '../schemas/crew-chat-message.schema';
import {
  CrewChatOriginal,
  CrewChatOriginalDocument,
} from '../schemas/crew-chat-original.schema';

export type NewCrewChatMessage = {
  crewId: string;
  userId: string;
  kind: CrewChatKind;
  text: string | null;
  sticker: string | null;
  masked: boolean;
};

@Injectable()
export class CrewChatRepository {
  constructor(
    @InjectModel(CrewChatMessage.name)
    private readonly messageModel: Model<CrewChatMessageDocument>,
    @InjectModel(CrewChatOriginal.name)
    private readonly originalModel: Model<CrewChatOriginalDocument>,
  ) {}

  async insert(
    data: NewCrewChatMessage,
  ): Promise<MongoEntity<CrewChatMessage>> {
    const doc = await this.messageModel.create({
      ...data,
      crewId: new Types.ObjectId(data.crewId),
      userId: new Types.ObjectId(data.userId),
    });
    return doc.toObject();
  }

  /** A system line: no sender, so a Block never hides it. */
  async insertSystem(
    crewId: string,
    event: CrewChatEvent,
    text: string,
    vars: Record<string, string>,
  ): Promise<MongoEntity<CrewChatMessage>> {
    const doc = await this.messageModel.create({
      crewId: new Types.ObjectId(crewId),
      userId: null,
      kind: CrewChatKind.SYSTEM,
      text,
      sticker: null,
      masked: false,
      event,
      vars,
    });
    return doc.toObject();
  }

  async insertOriginal(
    messageId: string,
    crewId: string,
    userId: string,
    text: string,
  ): Promise<void> {
    await this.originalModel.create({
      messageId: new Types.ObjectId(messageId),
      crewId: new Types.ObjectId(crewId),
      userId: new Types.ObjectId(userId),
      text,
    });
  }

  /** Newest first, between `since` and `before`, skipping `hideUserIds`. */
  async findPage(opts: {
    crewId: string;
    since: Date;
    before: Date;
    hideUserIds: string[];
    limit: number;
  }): Promise<MongoEntity<CrewChatMessage>[]> {
    const hide = opts.hideUserIds
      .filter((id) => Types.ObjectId.isValid(id))
      .map((id) => new Types.ObjectId(id));
    return await this.messageModel
      .find({
        crewId: new Types.ObjectId(opts.crewId),
        createdAt: { $gte: opts.since, $lt: opts.before },
        ...(hide.length ? { userId: { $nin: hide } } : {}),
      })
      .sort({ createdAt: -1, _id: -1 })
      .limit(opts.limit)
      .lean();
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    const id = new Types.ObjectId(crewId);
    await Promise.all([
      this.messageModel.deleteMany({ crewId: id }),
      this.originalModel.deleteMany({ crewId: id }),
    ]);
  }

  async deleteByUserId(userId: string): Promise<void> {
    const id = new Types.ObjectId(userId);
    await Promise.all([
      this.messageModel.deleteMany({ userId: id }),
      this.originalModel.deleteMany({ userId: id }),
    ]);
  }
}
