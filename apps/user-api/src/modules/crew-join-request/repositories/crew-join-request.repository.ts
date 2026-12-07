import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  CrewJoinKind,
  CrewJoinRequest,
  CrewJoinRequestDocument,
  CrewJoinStatus,
} from '../schemas/crew-join-request.schema';

@Injectable()
export class CrewJoinRequestRepository {
  constructor(
    @InjectModel(CrewJoinRequest.name)
    private readonly requestModel: Model<CrewJoinRequestDocument>,
  ) {}

  async findPendingByCrew(
    crewId: string,
    kind: CrewJoinKind,
  ): Promise<MongoEntity<CrewJoinRequest>[]> {
    return await this.requestModel
      .find({
        crewId: new Types.ObjectId(crewId),
        kind,
        status: CrewJoinStatus.PENDING,
      })
      .sort({ createdAt: 1 })
      .lean();
  }

  async findPendingForUser(
    userId: string,
    kind: CrewJoinKind,
  ): Promise<MongoEntity<CrewJoinRequest>[]> {
    return await this.requestModel
      .find({
        userId: new Types.ObjectId(userId),
        kind,
        status: CrewJoinStatus.PENDING,
      })
      .sort({ createdAt: -1 })
      .lean();
  }

  async create(data: {
    crewId: string;
    userId: string;
    kind: CrewJoinKind;
    invitedBy?: string | null;
  }): Promise<CrewJoinRequestDocument> {
    const request = new this.requestModel({
      crewId: new Types.ObjectId(data.crewId),
      userId: new Types.ObjectId(data.userId),
      kind: data.kind,
      invitedBy: data.invitedBy ? new Types.ObjectId(data.invitedBy) : null,
      status: CrewJoinStatus.PENDING,
    });
    return await request.save();
  }

  async findById(id: string): Promise<MongoEntity<CrewJoinRequest> | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return await this.requestModel.findById(id).lean();
  }

  async findPendingBetween(
    crewId: string,
    userId: string,
    kind: CrewJoinKind,
  ): Promise<MongoEntity<CrewJoinRequest> | null> {
    return await this.requestModel
      .findOne({
        crewId: new Types.ObjectId(crewId),
        userId: new Types.ObjectId(userId),
        kind,
        status: CrewJoinStatus.PENDING,
      })
      .lean();
  }

  async findPendingInvitesForUsers(
    crewId: string,
    userIds: string[],
  ): Promise<MongoEntity<CrewJoinRequest>[]> {
    if (userIds.length === 0) return [];
    return await this.requestModel
      .find({
        crewId: new Types.ObjectId(crewId),
        userId: { $in: userIds.map((id) => new Types.ObjectId(id)) },
        kind: CrewJoinKind.INVITE,
        status: CrewJoinStatus.PENDING,
      })
      .lean();
  }

  async setStatus(
    id: string,
    status: CrewJoinStatus,
  ): Promise<MongoEntity<CrewJoinRequest> | null> {
    return await this.requestModel
      .findByIdAndUpdate(id, { $set: { status } }, { returnDocument: 'after' })
      .lean();
  }

  /**
   * The player's other pending join requests, then marks them cancelled.
   * Invites stay pending: they never expire (Crew System R8).
   */
  async cancelOtherRequests(
    userId: string,
    exceptId: string | null,
  ): Promise<MongoEntity<CrewJoinRequest>[]> {
    const filter = {
      userId: new Types.ObjectId(userId),
      kind: CrewJoinKind.REQUEST,
      status: CrewJoinStatus.PENDING,
      ...(exceptId ? { _id: { $ne: new Types.ObjectId(exceptId) } } : {}),
    };
    return await this.cancelWhere(filter);
  }

  /** A crew's pending join requests, then marks them cancelled (switch to Private). */
  async cancelPendingRequestsOfCrew(
    crewId: string,
  ): Promise<MongoEntity<CrewJoinRequest>[]> {
    return await this.cancelWhere({
      crewId: new Types.ObjectId(crewId),
      kind: CrewJoinKind.REQUEST,
      status: CrewJoinStatus.PENDING,
    });
  }

  /** Invites a crew sent since `since` (any status): the per-day invite limit. */
  async countInvitesSentSince(crewId: string, since: Date): Promise<number> {
    return await this.requestModel.countDocuments({
      crewId: new Types.ObjectId(crewId),
      kind: CrewJoinKind.INVITE,
      createdAt: { $gte: since },
    });
  }

  private async cancelWhere(
    filter: Record<string, unknown>,
  ): Promise<MongoEntity<CrewJoinRequest>[]> {
    const docs = await this.requestModel.find(filter).lean();
    if (docs.length === 0) return [];
    // Only the rows read above, so a row added meanwhile is not cancelled unseen.
    await this.requestModel.updateMany(
      {
        _id: { $in: docs.map((doc) => doc._id) },
        status: CrewJoinStatus.PENDING,
      },
      { $set: { status: CrewJoinStatus.CANCELLED } },
    );
    return docs;
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.requestModel.deleteMany({
      crewId: new Types.ObjectId(crewId),
    });
  }

  /** Account deletion: the player's requests and invites; unlinks invites they sent. */
  async deleteByUserId(userId: string): Promise<void> {
    const id = new Types.ObjectId(userId);
    await this.requestModel.deleteMany({ userId: id });
    await this.requestModel.updateMany(
      { invitedBy: id },
      { $set: { invitedBy: null } },
    );
  }
}
