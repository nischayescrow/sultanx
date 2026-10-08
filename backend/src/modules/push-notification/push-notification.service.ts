import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Types } from 'mongoose';
import { CrewMemberService } from '@/modules/crew-member/crew-member.service';
import { CrewService } from '@/modules/crew/crew.service';
import { UserService } from '@/modules/user/user.service';
import { UserBrief } from '@/modules/user/types/user.type';
import { UserAccStatus } from '@/modules/user/schemas/user.schema';
import {
  MAX_GROUP_MEMBERS,
} from './push-notification.constants';
import { PushNotificationWorker } from './push-notification.worker';
import {
  AddGroupMembersDto,
  CreateNotificationGroupDto,
  PreviewPushDto,
  PushContentDto,
  SavePushDraftDto,
  SendPushDto,
  TestPushDto,
  UpdateNotificationGroupDto,
} from './dto/push-notification.dto';
import { NotificationCampaignRepository } from './repositories/notification-campaign.repository';
import { CampaignRecord } from './repositories/notification-campaign.repository';
import { NotificationGroupMemberRepository } from './repositories/notification-group-member.repository';
import { NotificationGroupRepository } from './repositories/notification-group.repository';
import {
  NotificationCampaign,
  PushAudienceType,
  PushCampaignStatus,
  PushDataEntry,
} from './schemas/notification-campaign.schema';
import { NotificationGroup } from './schemas/notification-group.schema';
import { MongoEntity } from '@/types/common.type';
import {
  NotificationCampaignDoc,
  NotificationGroupDoc,
  NotificationGroupMemberDoc,
  PushPreview,
} from './types/push-notification.type';

type AudienceSnapshot = {
  audienceType: PushAudienceType;
  playerIds: Types.ObjectId[];
  groupId: Types.ObjectId | null;
  crewId: Types.ObjectId | null;
  audienceLabel: string;
};

@Injectable()
export class PushNotificationService {
  constructor(
    private readonly groupRepo: NotificationGroupRepository,
    private readonly memberRepo: NotificationGroupMemberRepository,
    private readonly campaignRepo: NotificationCampaignRepository,
    private readonly userService: UserService,
    private readonly crewService: CrewService,
    private readonly crewMemberService: CrewMemberService,
    private readonly worker: PushNotificationWorker,
  ) {}

  async searchGroups(text: string | undefined, limit = 10, page = 0) {
    const safe = this.page(limit, page);
    const result = await this.groupRepo.search(text, safe.limit, safe.page);
    const data = await Promise.all(result.data.map((group) => this.toGroupDoc(group)));

    return { data, total: result.total, page: safe.page, limit: safe.limit };
  }

  async createGroup(dto: CreateNotificationGroupDto, adminId?: string) {
    const created = await this.groupRepo.create({
      name: dto.name.trim(),
      note: dto.note?.trim() || null,
      createdBy: this.adminId(adminId),
    });

    return {
      message: 'Group created',
      data: await this.toGroupDoc(created),
    };
  }

  async updateGroup(id: string, dto: UpdateNotificationGroupDto) {
    const existing = await this.requireGroup(id);
    const updated = await this.groupRepo.update(String(existing._id), {
      name: dto.name?.trim(),
      note: dto.note === undefined ? undefined : dto.note.trim() || null,
    });

    if (!updated) {
      throw new NotFoundException('Group not found');
    }

    return {
      message: 'Group updated',
      data: await this.toGroupDoc(updated),
    };
  }

  async deleteGroup(id: string) {
    const existing = await this.requireGroup(id);
    await this.memberRepo.deleteByGroupId(String(existing._id));
    await this.groupRepo.deleteById(String(existing._id));
    return { message: 'Group deleted' };
  }

  async listMembers(groupId: string, limit = 10, page = 0) {
    await this.requireGroup(groupId);
    const safe = this.page(limit, page);
    const result = await this.memberRepo.findPage(groupId, safe.limit, safe.page);
    const briefs = await this.userService.findBriefByIds(
      result.data.map((member) => String(member.userId)),
    );
    const byId = new Map(briefs.map((brief) => [brief.id, brief]));

    const data: NotificationGroupMemberDoc[] = result.data.map((member) => {
      const user = byId.get(String(member.userId));
      return {
        userId: String(member.userId),
        playerId: user?.playerId ?? '',
        firstName: user?.firstName ?? null,
        lastName: user?.lastName ?? null,
        accStatus: user?.accStatus ?? null,
        hasToken: user?.hasToken ?? false,
      };
    });

    return { data, total: result.total, page: safe.page, limit: safe.limit };
  }

  async addMembers(groupId: string, dto: AddGroupMembersDto) {
    const group = await this.requireGroup(groupId);
    const unique = [...new Set(dto.userIds)];
    const found = await this.userService.findExistingIds(unique);

    if (found.length !== unique.length) {
      throw new BadRequestException('One or more players were not found');
    }

    const current = await this.memberRepo.count(String(group._id));
    const already = await this.memberRepo.countExisting(String(group._id), unique);
    if (current + (unique.length - already) > MAX_GROUP_MEMBERS) {
      throw new BadRequestException(
        `A group can hold at most ${MAX_GROUP_MEMBERS} players`,
      );
    }

    await this.memberRepo.addMany(String(group._id), unique);
    return {
      message: 'Players added',
      data: await this.toGroupDoc(group),
    };
  }

  async removeMember(groupId: string, userId: string) {
    const group = await this.requireGroup(groupId);
    await this.memberRepo.remove(String(group._id), userId);
    return { message: 'Player removed' };
  }

  async searchCampaigns(
    text: string | undefined,
    status: string | undefined,
    limit = 10,
    page = 0,
  ) {
    const safe = this.page(limit, page);
    const statusNumber =
      status === undefined || status === '' ? undefined : Number(status);
    const result = await this.campaignRepo.search(
      text,
      statusNumber,
      safe.limit,
      safe.page,
    );
    const names = await this.adminNames(result.data.map((row) => String(row.createdBy)));

    return {
      data: result.data.map((row) => this.toCampaignDoc(row, names)),
      total: result.total,
      page: safe.page,
      limit: safe.limit,
    };
  }

  async findCampaign(id: string) {
    const campaign = await this.requireCampaign(id);
    const names = await this.adminNames([String(campaign.createdBy)]);
    const doc = this.toCampaignDoc(campaign, names, true);

    if (campaign.audienceType === PushAudienceType.PLAYERS) {
      doc.players = await this.userService.findBriefByIds(
        campaign.playerIds.map((playerId) => String(playerId)),
      );
    }

    return { data: doc };
  }

  async saveDraft(dto: SavePushDraftDto, adminId?: string, draftId?: string) {
    const content = this.normalizeContent(dto);
    const audience = await this.optionalAudience(dto);
    const payload = {
      ...content,
      ...audience,
      scheduledAt: this.parseSchedule(dto.scheduledAt, false),
    };

    if (draftId) {
      const existing = await this.requireCampaign(draftId);
      if (existing.status !== PushCampaignStatus.DRAFT) {
        throw new BadRequestException('Only a draft can be edited');
      }
      const updated = await this.campaignRepo.updateById(draftId, payload);
      if (!updated) throw new NotFoundException('Notification not found');
      const names = await this.adminNames([String(updated.createdBy)]);
      return { message: 'Draft saved', data: this.toCampaignDoc(updated, names) };
    }

    const created = await this.campaignRepo.create({
      ...payload,
      status: PushCampaignStatus.DRAFT,
      createdBy: new Types.ObjectId(this.adminId(adminId)),
      idempotencyKey: randomUUID(),
      isTest: false,
      targetedCount: 0,
      successCount: 0,
      failureCount: 0,
      failures: [],
      cancelRequested: false,
    });
    const names = await this.adminNames([String(created.createdBy)]);
    return { message: 'Draft saved', data: this.toCampaignDoc(created, names) };
  }

  async send(dto: SendPushDto, adminId?: string) {
    const content = this.normalizeContent(dto);
    const audience = await this.requireAudience(dto);
    const scheduledAt = this.parseSchedule(dto.scheduledAt, true);
    const status = scheduledAt
      ? PushCampaignStatus.SCHEDULED
      : PushCampaignStatus.SENDING;
    const payload: Partial<NotificationCampaign> = {
      ...content,
      ...audience,
      scheduledAt,
      status,
      isTest: false,
      cancelRequested: false,
      errorMessage: null,
      lockedAt: null,
    };

    if (dto.id) {
      const updated = await this.campaignRepo.markDraftReady(dto.id, payload);
      if (!updated) {
        throw new ConflictException('This draft was already sent');
      }
      if (status === PushCampaignStatus.SENDING) this.worker.wake();
      const names = await this.adminNames([String(updated.createdBy)]);
      return {
        message: scheduledAt ? 'Notification scheduled' : 'Notification queued',
        data: this.toCampaignDoc(updated, names),
      };
    }

    const key = dto.idempotencyKey!;
    const existing = await this.campaignRepo.findByIdempotencyKey(key);
    if (existing) {
      const names = await this.adminNames([String(existing.createdBy)]);
      return {
        message: 'Notification already accepted',
        data: this.toCampaignDoc(existing, names),
      };
    }

    try {
      const created = await this.campaignRepo.create({
        ...payload,
        createdBy: new Types.ObjectId(this.adminId(adminId)),
        idempotencyKey: key,
        targetedCount: 0,
        successCount: 0,
        failureCount: 0,
        failures: [],
      });
      if (status === PushCampaignStatus.SENDING) this.worker.wake();
      const names = await this.adminNames([String(created.createdBy)]);
      return {
        message: scheduledAt ? 'Notification scheduled' : 'Notification queued',
        data: this.toCampaignDoc(created, names),
      };
    } catch (error: any) {
      if (error?.code === 11000) {
        const raced = await this.campaignRepo.findByIdempotencyKey(key);
        if (raced) {
          const names = await this.adminNames([String(raced.createdBy)]);
          return {
            message: 'Notification already accepted',
            data: this.toCampaignDoc(raced, names),
          };
        }
      }
      throw error;
    }
  }

  async sendTest(dto: TestPushDto, adminId?: string) {
    const existing = await this.campaignRepo.findByIdempotencyKey(dto.idempotencyKey);
    if (existing) {
      const names = await this.adminNames([String(existing.createdBy)]);
      return {
        message: 'Test already accepted',
        data: this.toCampaignDoc(existing, names),
      };
    }

    const [player] = await this.userService.findBriefByIds([dto.userId]);
    if (!player) throw new NotFoundException('Player not found');
    if (player.accStatus !== UserAccStatus.ACTIVE) {
      throw new BadRequestException('Player account is not active');
    }
    if (!player.hasToken) {
      throw new BadRequestException('This player has no device registration');
    }

    const content = this.normalizeContent(dto);
    try {
      const created = await this.campaignRepo.create({
        ...content,
        audienceType: PushAudienceType.PLAYERS,
        playerIds: [new Types.ObjectId(dto.userId)],
        groupId: null,
        crewId: null,
        audienceLabel: `Test: ${this.personName(player)}`,
        status: PushCampaignStatus.SENDING,
        scheduledAt: null,
        createdBy: new Types.ObjectId(this.adminId(adminId)),
        isTest: true,
        idempotencyKey: dto.idempotencyKey,
        targetedCount: 0,
        successCount: 0,
        failureCount: 0,
        failures: [],
        cancelRequested: false,
      });
      this.worker.wake();
      const names = await this.adminNames([String(created.createdBy)]);
      return { message: 'Test queued', data: this.toCampaignDoc(created, names) };
    } catch (error: any) {
      if (error?.code === 11000) {
        const raced = await this.campaignRepo.findByIdempotencyKey(dto.idempotencyKey);
        if (raced) {
          const names = await this.adminNames([String(raced.createdBy)]);
          return {
            message: 'Test already accepted',
            data: this.toCampaignDoc(raced, names),
          };
        }
      }
      throw error;
    }
  }

  async copyCampaign(id: string, adminId?: string) {
    const source = await this.requireCampaign(id);
    const created = await this.campaignRepo.create({
      titleEn: source.titleEn,
      bodyEn: source.bodyEn,
      titleAr: source.titleAr,
      bodyAr: source.bodyAr,
      deepLink: source.deepLink,
      data: source.data,
      audienceType: source.audienceType,
      playerIds: source.playerIds,
      groupId: source.groupId,
      crewId: source.crewId,
      audienceLabel: source.audienceLabel,
      status: PushCampaignStatus.DRAFT,
      scheduledAt: null,
      createdBy: new Types.ObjectId(this.adminId(adminId)),
      isTest: false,
      idempotencyKey: randomUUID(),
      targetedCount: 0,
      successCount: 0,
      failureCount: 0,
      failures: [],
      cancelRequested: false,
      errorMessage: null,
      lastUserId: null,
      lockedAt: null,
    });
    const names = await this.adminNames([String(created.createdBy)]);
    return { message: 'Draft created', data: this.toCampaignDoc(created, names) };
  }

  async cancelCampaign(id: string) {
    const current = await this.requireCampaign(id);
    if (
      current.status !== PushCampaignStatus.DRAFT &&
      current.status !== PushCampaignStatus.SCHEDULED &&
      current.status !== PushCampaignStatus.SENDING
    ) {
      throw new BadRequestException('This notification can no longer be cancelled');
    }

    const closeNow = current.status !== PushCampaignStatus.SENDING;
    const updated = await this.campaignRepo.requestCancel(id, closeNow);
    if (!updated) {
      throw new ConflictException('This notification can no longer be cancelled');
    }

    return {
      message: closeNow
        ? 'Notification cancelled'
        : 'Cancellation requested. Sends already handed to Firebase will still arrive.',
    };
  }

  async preview(dto: PreviewPushDto): Promise<PushPreview> {
    if (dto.audienceType === PushAudienceType.ALL_ACTIVE) {
      const [audienceSize, deliverable] = await Promise.all([
        this.userService.countForPush({
          activeOnly: true,
          withToken: false,
          excludeAdmins: true,
        }),
        this.userService.countForPush({
          activeOnly: true,
          withToken: true,
          excludeAdmins: true,
        }),
      ]);
      return { audienceSize, deliverable };
    }

    if (dto.audienceType === PushAudienceType.PLAYERS) {
      const ids = [...new Set(dto.playerIds ?? [])];
      const deliverable = await this.userService.countForPush({
        userIds: ids,
        activeOnly: true,
        withToken: true,
        excludeAdmins: false,
      });
      return { audienceSize: ids.length, deliverable };
    }

    if (dto.audienceType === PushAudienceType.GROUP) {
      if (!dto.groupId) throw new BadRequestException('Group is required');
      await this.requireGroup(dto.groupId);
      const userIds = await this.memberRepo.findAllUserIds(dto.groupId);
      const deliverable = await this.userService.countForPush({
        userIds,
        activeOnly: true,
        withToken: true,
        excludeAdmins: false,
      });
      return { audienceSize: userIds.length, deliverable };
    }

    if (!dto.crewId) throw new BadRequestException('Crew is required');
    await this.crewService.getSummary(dto.crewId);
    const userIds = await this.crewMemberService.findAllUserIds(dto.crewId);
    const deliverable = await this.userService.countForPush({
      userIds,
      activeOnly: true,
      withToken: true,
      excludeAdmins: false,
    });
    return { audienceSize: userIds.length, deliverable };
  }

  private async optionalAudience(dto: SavePushDraftDto): Promise<AudienceSnapshot> {
    if (dto.audienceType === undefined || dto.audienceType === null) {
      return {
        audienceType: PushAudienceType.PLAYERS,
        playerIds: [],
        groupId: null,
        crewId: null,
        audienceLabel: 'Draft',
      };
    }

    if (
      dto.audienceType === PushAudienceType.PLAYERS &&
      !(dto.playerIds && dto.playerIds.length)
    ) {
      return {
        audienceType: PushAudienceType.PLAYERS,
        playerIds: [],
        groupId: null,
        crewId: null,
        audienceLabel: 'Selected players',
      };
    }

    if (dto.audienceType === PushAudienceType.GROUP && !dto.groupId) {
      return {
        audienceType: PushAudienceType.GROUP,
        playerIds: [],
        groupId: null,
        crewId: null,
        audienceLabel: 'Group',
      };
    }

    if (dto.audienceType === PushAudienceType.CREW && !dto.crewId) {
      return {
        audienceType: PushAudienceType.CREW,
        playerIds: [],
        groupId: null,
        crewId: null,
        audienceLabel: 'Crew',
      };
    }

    return this.requireAudience({
      audienceType: dto.audienceType,
      playerIds: dto.playerIds,
      groupId: dto.groupId,
      crewId: dto.crewId,
    });
  }

  private async requireAudience(dto: {
    audienceType: PushAudienceType;
    playerIds?: string[];
    groupId?: string;
    crewId?: string;
  }): Promise<AudienceSnapshot> {
    if (dto.audienceType === PushAudienceType.PLAYERS) {
      const unique = [...new Set(dto.playerIds ?? [])];
      const found = await this.userService.findExistingIds(unique);
      if (found.length !== unique.length) {
        throw new BadRequestException('One or more players were not found');
      }
      const briefs = await this.userService.findBriefByIds(unique);
      const label =
        briefs.length === 1
          ? this.personName(briefs[0])
          : `${unique.length} players`;
      return {
        audienceType: PushAudienceType.PLAYERS,
        playerIds: unique.map((id) => new Types.ObjectId(id)),
        groupId: null,
        crewId: null,
        audienceLabel: label,
      };
    }

    if (dto.audienceType === PushAudienceType.GROUP) {
      const group = await this.requireGroup(dto.groupId!);
      const count = await this.memberRepo.count(String(group._id));
      if (count === 0) {
        throw new BadRequestException('This group has no players');
      }
      return {
        audienceType: PushAudienceType.GROUP,
        playerIds: [],
        groupId: group._id,
        crewId: null,
        audienceLabel: group.name,
      };
    }

    if (dto.audienceType === PushAudienceType.CREW) {
      const crew = await this.crewService.getSummary(dto.crewId!);
      const members = await this.crewMemberService.findAllUserIds(crew.id);
      if (!members.length) {
        throw new BadRequestException('This crew has no players');
      }
      return {
        audienceType: PushAudienceType.CREW,
        playerIds: [],
        groupId: null,
        crewId: new Types.ObjectId(crew.id),
        audienceLabel: crew.name,
      };
    }

    return {
      audienceType: PushAudienceType.ALL_ACTIVE,
      playerIds: [],
      groupId: null,
      crewId: null,
      audienceLabel: 'All active users',
    };
  }

  private normalizeContent(dto: PushContentDto) {
    const titleEn = dto.titleEn.trim();
    const bodyEn = dto.bodyEn.trim();
    const data: PushDataEntry[] = [];
    const seen = new Set<string>();

    for (const entry of dto.data ?? []) {
      const key = entry.key.trim();
      if (!key || key === 'deepLink' || key === 'campaignId') continue;
      if (seen.has(key)) {
        throw new BadRequestException(`Duplicate data key ${key}`);
      }
      seen.add(key);
      data.push({ key, value: entry.value });
    }

    return {
      titleEn,
      bodyEn,
      titleAr: dto.titleAr?.trim() || titleEn,
      bodyAr: dto.bodyAr?.trim() || bodyEn,
      deepLink: dto.deepLink?.trim() || null,
      data,
    };
  }

  private parseSchedule(value: string | undefined, rejectPast: boolean): Date | null {
    if (!value) return null;
    const when = new Date(value);
    if (Number.isNaN(when.getTime())) {
      throw new BadRequestException('Schedule time is invalid');
    }
    if (when.getTime() <= Date.now() + 5000) {
      if (rejectPast) return null;
      throw new BadRequestException('Schedule time must be in the future');
    }
    return when;
  }

  private async toGroupDoc(
    group: MongoEntity<NotificationGroup>,
  ): Promise<NotificationGroupDoc> {
    const memberIds = await this.memberRepo.findAllUserIds(String(group._id));
    const deliverable = await this.userService.countForPush({
      userIds: memberIds,
      activeOnly: true,
      withToken: true,
      excludeAdmins: false,
    });

    return {
      id: String(group._id),
      name: group.name,
      note: group.note ?? null,
      memberCount: memberIds.length,
      deliverable,
      createdAt: group.createdAt,
      updatedAt: group.updatedAt,
    };
  }

  private toCampaignDoc(
    campaign: CampaignRecord,
    names: Map<string, string>,
    withFailures = false,
  ): NotificationCampaignDoc {
    const doc: NotificationCampaignDoc = {
      id: String(campaign._id),
      titleEn: campaign.titleEn,
      bodyEn: campaign.bodyEn,
      titleAr: campaign.titleAr,
      bodyAr: campaign.bodyAr,
      deepLink: campaign.deepLink ?? null,
      data: (campaign.data ?? []).map((entry) => ({
        key: entry.key,
        value: entry.value,
      })),
      audienceType: campaign.audienceType,
      playerIds: (campaign.playerIds ?? []).map((id) => String(id)),
      groupId: campaign.groupId ? String(campaign.groupId) : null,
      crewId: campaign.crewId ? String(campaign.crewId) : null,
      audienceLabel: campaign.audienceLabel,
      status: campaign.status,
      scheduledAt: campaign.scheduledAt ?? null,
      sentAt: campaign.sentAt ?? null,
      createdBy: String(campaign.createdBy),
      createdByName: names.get(String(campaign.createdBy)) ?? '',
      targetedCount: campaign.targetedCount ?? 0,
      successCount: campaign.successCount ?? 0,
      failureCount: campaign.failureCount ?? 0,
      isTest: campaign.isTest ?? false,
      errorMessage: campaign.errorMessage ?? null,
      createdAt: campaign.createdAt,
      updatedAt: campaign.updatedAt,
    };

    if (withFailures) {
      doc.failures = (campaign.failures ?? []).map((failure) => ({
        userId: String(failure.userId),
        playerId: failure.playerId,
        reason: failure.reason,
      }));
    }

    return doc;
  }

  private async adminNames(ids: string[]): Promise<Map<string, string>> {
    const briefs = await this.userService.findBriefByIds([...new Set(ids)]);
    return new Map(briefs.map((brief) => [brief.id, this.personName(brief)]));
  }

  private personName(user: UserBrief): string {
    const name = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
    return name || user.playerId;
  }

  private async requireGroup(id: string): Promise<MongoEntity<NotificationGroup>> {
    const group = await this.groupRepo.findById(id);
    if (!group) throw new NotFoundException('Group not found');
    return group;
  }

  private async requireCampaign(id: string): Promise<CampaignRecord> {
    const campaign = await this.campaignRepo.findById(id);
    if (!campaign) throw new NotFoundException('Notification not found');
    return campaign;
  }

  private adminId(adminId?: string): string {
    if (!adminId) throw new UnauthorizedException();
    return adminId;
  }

  private page(limit: number, page: number) {
    const safeLimit = Number(limit) > 0 ? Math.min(Number(limit), 100) : 10;
    const safePage = Number(page) >= 0 ? Number(page) : 0;
    return { limit: safeLimit, page: safePage };
  }
}
