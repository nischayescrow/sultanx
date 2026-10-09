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
import { PushCountFilter, UserBrief } from '@/modules/user/types/user.type';
import { DevicePlatform, PlayerRankNo, UserAccStatus } from '@/modules/user/schemas/user.schema';
import { Language } from '@/types/common.type';
import {
  MAX_GROUP_MEMBERS,
  PREVIEW_PLAYER_LIMIT,
} from './push-notification.constants';
import { NotificationTemplateService } from './notification-template.service';
import {
  applyTemplateVariables,
  lintCampaignCopy,
} from './notification-linter';
import { PushNotificationWorker } from './push-notification.worker';
import {
  AddGroupMembersDto,
  CampaignBuilderDto,
  CreateNotificationGroupDto,
  PreviewPushDto,
  PushContentDto,
  PushPlayerFilterDto,
  SavePushDraftDto,
  SendPushDto,
  TestPushDto,
  UpdateNotificationGroupDto,
  ApproveCampaignDto,
  ReturnCampaignDto,
} from './dto/push-notification.dto';
import { NotificationAuditRepository } from './repositories/notification-audit.repository';
import { NotificationCampaignRepository } from './repositories/notification-campaign.repository';
import { CampaignRecord } from './repositories/notification-campaign.repository';
import { NotificationGroupMemberRepository } from './repositories/notification-group-member.repository';
import { NotificationGroupRepository } from './repositories/notification-group.repository';
import {
  NotificationCampaign,
  PushAudienceType,
  PushCampaignStatus,
  PushDataEntry,
  PushPlayerFilter,
  PushScheduleMode,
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
  playerFilter: PushPlayerFilter | null;
};

@Injectable()
export class PushNotificationService {
  constructor(
    private readonly groupRepo: NotificationGroupRepository,
    private readonly memberRepo: NotificationGroupMemberRepository,
    private readonly campaignRepo: NotificationCampaignRepository,
    private readonly templateService: NotificationTemplateService,
    private readonly auditRepo: NotificationAuditRepository,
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
    const actor = this.adminId(adminId);
    const content = await this.bindTemplate(dto);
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
      await this.auditCampaign(actor, 'campaign.draft', updated);
      const names = await this.adminNames([String(updated.createdBy)]);
      return { message: 'Draft saved', data: this.toCampaignDoc(updated, names) };
    }

    const created = await this.campaignRepo.create({
      ...payload,
      status: PushCampaignStatus.DRAFT,
      createdBy: new Types.ObjectId(actor),
      idempotencyKey: randomUUID(),
      isTest: false,
      targetedCount: 0,
      successCount: 0,
      failureCount: 0,
      failures: [],
      cancelRequested: false,
    });
    await this.auditCampaign(actor, 'campaign.draft', created);
    const names = await this.adminNames([String(created.createdBy)]);
    return { message: 'Draft saved', data: this.toCampaignDoc(created, names) };
  }

  async submitReview(dto: SendPushDto, adminId?: string) {
    const actor = this.adminId(adminId);
    const content = await this.bindTemplate(dto);
    const audience = await this.requireAudience(dto);
    const payload: Partial<NotificationCampaign> = {
      ...content,
      ...audience,
      scheduledAt: this.parseSchedule(dto.scheduledAt, false),
      status: PushCampaignStatus.IN_REVIEW,
      isTest: false,
      cancelRequested: false,
      errorMessage: null,
      lockedAt: null,
    };

    if (dto.id) {
      const existing = await this.requireCampaign(dto.id);
      if (existing.status !== PushCampaignStatus.DRAFT) {
        throw new BadRequestException('Only a draft can be submitted for review');
      }
      const updated = await this.campaignRepo.updateById(dto.id, payload);
      if (!updated) throw new NotFoundException('Notification not found');
      await this.auditCampaign(actor, 'campaign.submit', updated);
      const names = await this.adminNames([String(updated.createdBy)]);
      return {
        message: 'Submitted for review',
        data: this.toCampaignDoc(updated, names),
      };
    }

    const created = await this.campaignRepo.create({
      ...payload,
      createdBy: new Types.ObjectId(actor),
      idempotencyKey: randomUUID(),
      targetedCount: 0,
      successCount: 0,
      failureCount: 0,
      failures: [],
    });
    await this.auditCampaign(actor, 'campaign.submit', created);
    const names = await this.adminNames([String(created.createdBy)]);
    return {
      message: 'Submitted for review',
      data: this.toCampaignDoc(created, names),
    };
  }

  async send(_dto: SendPushDto, _adminId?: string) {
    throw new BadRequestException(
      'Submit the campaign for review. Approval is what queues the send.',
    );
  }

  async reviewDetail(id: string) {
    const campaign = await this.requireCampaign(id);
    if (campaign.status !== PushCampaignStatus.IN_REVIEW) {
      throw new BadRequestException('Only a campaign in review can be opened here');
    }

    const names = await this.adminNames([String(campaign.createdBy)]);
    const doc = this.toCampaignDoc(campaign, names, true);
    if (campaign.audienceType === PushAudienceType.PLAYERS) {
      doc.players = await this.userService.findBriefByIds(
        campaign.playerIds.map((playerId) => String(playerId)),
      );
    }

    return {
      data: doc,
      lint: lintCampaignCopy(this.lintCopy(campaign)),
      audience: await this.preview(this.previewFromCampaign(campaign)),
    };
  }

  async approve(id: string, dto: ApproveCampaignDto, adminId?: string) {
    const actor = this.adminId(adminId);
    const campaign = await this.requireCampaign(id);
    if (campaign.status !== PushCampaignStatus.IN_REVIEW) {
      throw new BadRequestException('Only a campaign in review can be approved');
    }

    const values: Record<string, string> = {};
    for (const entry of dto.variables ?? []) {
      values[entry.key] = entry.value.trim();
    }

    const rendered = {
      titleEn: applyTemplateVariables(campaign.titleEn, values).trim(),
      bodyEn: applyTemplateVariables(campaign.bodyEn, values).trim(),
      ctaEn: applyTemplateVariables(campaign.ctaEn ?? '', values).trim() || null,
      titleAr: applyTemplateVariables(campaign.titleAr, values).trim(),
      bodyAr: applyTemplateVariables(campaign.bodyAr, values).trim(),
      ctaAr: applyTemplateVariables(campaign.ctaAr ?? '', values).trim() || null,
    };

    if (rendered.titleEn.length > 120 || rendered.titleAr.length > 120) {
      throw new BadRequestException('A title is longer than 120 characters after filling variables');
    }
    if (rendered.bodyEn.length > 500 || rendered.bodyAr.length > 500) {
      throw new BadRequestException('A body is longer than 500 characters after filling variables');
    }

    const issues = lintCampaignCopy({
      ntId: campaign.ntId ?? null,
      ...rendered,
    });
    if (issues.length) {
      throw new BadRequestException(issues[0].message);
    }

    const scheduledAt =
      campaign.scheduledAt && campaign.scheduledAt.getTime() > Date.now() + 5000
        ? campaign.scheduledAt
        : null;
    const status = scheduledAt
      ? PushCampaignStatus.SCHEDULED
      : PushCampaignStatus.SENDING;

    const updated = await this.campaignRepo.updateIfStatus(
      id,
      PushCampaignStatus.IN_REVIEW,
      {
        ...rendered,
        scheduledAt,
        status,
        approvedBy: new Types.ObjectId(actor),
        approvedAt: new Date(),
        reviewComment: null,
        cancelRequested: false,
        errorMessage: null,
        lockedAt: null,
      },
    );
    if (!updated) {
      throw new ConflictException('This campaign is no longer in review');
    }

    if (status === PushCampaignStatus.SENDING) this.worker.wake();
    await this.auditCampaign(actor, 'campaign.approve', updated);
    const names = await this.adminNames([String(updated.createdBy)]);
    return {
      message: scheduledAt ? 'Approved and scheduled' : 'Approved and queued',
      data: this.toCampaignDoc(updated, names),
    };
  }

  async returnToDraft(id: string, dto: ReturnCampaignDto, adminId?: string) {
    const actor = this.adminId(adminId);
    const comment = dto.comment.trim();
    if (!comment) throw new BadRequestException('A comment is required');

    const updated = await this.campaignRepo.updateIfStatus(
      id,
      PushCampaignStatus.IN_REVIEW,
      {
        status: PushCampaignStatus.DRAFT,
        reviewComment: comment,
        approvedBy: null,
        approvedAt: null,
      },
    );
    if (!updated) {
      throw new BadRequestException('Only a campaign in review can be sent back');
    }

    await this.auditCampaign(actor, 'campaign.return', updated);
    const names = await this.adminNames([String(updated.createdBy)]);
    return {
      message: 'Sent back to draft',
      data: this.toCampaignDoc(updated, names),
    };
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
        playerFilter: null,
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
      imageUrl: source.imageUrl ?? null,
      ctaEn: source.ctaEn ?? null,
      ctaAr: source.ctaAr ?? null,
      ntId: source.ntId ?? null,
      templateVariant: source.templateVariant ?? null,
      templateEnId: source.templateEnId ?? null,
      templateArId: source.templateArId ?? null,
      scheduleMode: source.scheduleMode ?? PushScheduleMode.ONCE,
      localTime: source.localTime === true,
      holdoutPercent: source.holdoutPercent ?? null,
      data: source.data,
      audienceType: source.audienceType,
      playerIds: source.playerIds,
      groupId: source.groupId,
      crewId: source.crewId,
      audienceLabel: source.audienceLabel,
      playerFilter: source.playerFilter ?? null,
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
      current.status !== PushCampaignStatus.IN_REVIEW &&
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

  async deleteCampaign(id: string) {
    const current = await this.requireCampaign(id);
    if (current.status === PushCampaignStatus.SENDING) {
      throw new BadRequestException(
        'This notification is still sending. Cancel it, then delete the history record.',
      );
    }

    const deleted = await this.campaignRepo.deleteById(id);
    if (!deleted) {
      throw new ConflictException('This notification can no longer be deleted');
    }

    return { message: 'Notification deleted' };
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

    if (dto.audienceType === PushAudienceType.FILTER) {
      const playerFilter = this.normalizeFilter(dto.playerFilter);
      const base = this.filterCountQuery(playerFilter);
      const [audienceSize, deliverable, players] = await Promise.all([
        this.userService.countForPush({ ...base, withToken: false }),
        this.userService.countForPush({ ...base, withToken: true }),
        this.userService.listForPush({
          ...base,
          withToken: false,
          limit: PREVIEW_PLAYER_LIMIT,
        }),
      ]);
      return {
        audienceSize,
        deliverable,
        players: players.map((player) => ({
          playerId: player.playerId,
          firstName: player.firstName,
          lastName: player.lastName,
          hasToken: player.hasToken,
        })),
      };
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
        playerFilter: null,
      };
    }

    if (dto.audienceType === PushAudienceType.FILTER && !this.hasFilter(dto.playerFilter)) {
      return {
        audienceType: PushAudienceType.FILTER,
        playerIds: [],
        groupId: null,
        crewId: null,
        audienceLabel: 'Filtered players',
        playerFilter: null,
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
        playerFilter: null,
      };
    }

    if (dto.audienceType === PushAudienceType.GROUP && !dto.groupId) {
      return {
        audienceType: PushAudienceType.GROUP,
        playerIds: [],
        groupId: null,
        crewId: null,
        audienceLabel: 'Group',
        playerFilter: null,
      };
    }

    if (dto.audienceType === PushAudienceType.CREW && !dto.crewId) {
      return {
        audienceType: PushAudienceType.CREW,
        playerIds: [],
        groupId: null,
        crewId: null,
        audienceLabel: 'Crew',
        playerFilter: null,
      };
    }

    return this.requireAudience({
      audienceType: dto.audienceType,
      playerIds: dto.playerIds,
      groupId: dto.groupId,
      crewId: dto.crewId,
      playerFilter: dto.playerFilter,
    });
  }

  private async requireAudience(dto: {
    audienceType: PushAudienceType;
    playerIds?: string[];
    groupId?: string;
    crewId?: string;
    playerFilter?: PushPlayerFilterDto;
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
        playerFilter: null,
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
        playerFilter: null,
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
        playerFilter: null,
      };
    }

    if (dto.audienceType === PushAudienceType.FILTER) {
      const playerFilter = this.normalizeFilter(dto.playerFilter);
      const audienceSize = await this.userService.countForPush({
        ...this.filterCountQuery(playerFilter),
        withToken: false,
      });
      if (audienceSize === 0) {
        throw new BadRequestException('No active players match these filters');
      }
      return {
        audienceType: PushAudienceType.FILTER,
        playerIds: [],
        groupId: null,
        crewId: null,
        audienceLabel: this.filterLabel(playerFilter),
        playerFilter,
      };
    }

    return {
      audienceType: PushAudienceType.ALL_ACTIVE,
      playerIds: [],
      groupId: null,
      crewId: null,
      audienceLabel: 'All active users',
      playerFilter: null,
    };
  }

  private hasFilter(dto?: PushPlayerFilterDto): boolean {
    if (!dto) return false;
    return (
      (dto.ranks?.length ?? 0) > 0 ||
      dto.levelMin != null ||
      dto.levelMax != null ||
      dto.inactiveDays != null ||
      dto.platform != null ||
      !!dto.language ||
      dto.tutorialIncomplete === true ||
      dto.notInCrew === true
    );
  }

  private normalizeFilter(dto?: PushPlayerFilterDto): PushPlayerFilter {
    if (!this.hasFilter(dto) || !dto) {
      throw new BadRequestException('Choose at least one player filter');
    }
    if (
      dto.levelMin != null &&
      dto.levelMax != null &&
      dto.levelMin > dto.levelMax
    ) {
      throw new BadRequestException('Level from cannot be higher than level to');
    }

    return {
      ranks: [...new Set(dto.ranks ?? [])],
      levelMin: dto.levelMin ?? null,
      levelMax: dto.levelMax ?? null,
      inactiveDays: dto.inactiveDays ?? null,
      platform: dto.platform ?? null,
      language: dto.language ?? null,
      tutorialIncomplete: dto.tutorialIncomplete === true,
      notInCrew: dto.notInCrew === true,
    };
  }

  private filterCountQuery(filter: PushPlayerFilter): PushCountFilter {
    return {
      activeOnly: true,
      withToken: false,
      excludeAdmins: true,
      ranks: filter.ranks,
      levelMin: filter.levelMin,
      levelMax: filter.levelMax,
      inactiveBefore: filter.inactiveDays
        ? new Date(Date.now() - filter.inactiveDays * 24 * 60 * 60 * 1000)
        : null,
      platform: filter.platform,
      language: filter.language,
      tutorialIncomplete: filter.tutorialIncomplete,
      notInCrew: filter.notInCrew,
    };
  }

  private filterLabel(filter: PushPlayerFilter): string {
    const ranks: Record<number, string> = {
      [PlayerRankNo.SALIK]: 'Salik',
      [PlayerRankNo.SAQR]: 'Saqr',
      [PlayerRankNo.FURSAN]: 'Fursan',
      [PlayerRankNo.AMEER]: 'Ameer',
      [PlayerRankNo.MALIK]: 'Malik',
      [PlayerRankNo.SULTAN_X]: 'Sultan X',
    };
    const parts: string[] = [];

    if (filter.ranks.length) {
      parts.push(`Rank ${filter.ranks.map((rank) => ranks[rank] ?? String(rank)).join(', ')}`);
    }
    if (filter.levelMin != null && filter.levelMax != null) {
      parts.push(`Level ${filter.levelMin}–${filter.levelMax}`);
    } else if (filter.levelMin != null) {
      parts.push(`Level ${filter.levelMin}+`);
    } else if (filter.levelMax != null) {
      parts.push(`Level 1–${filter.levelMax}`);
    }
    if (filter.inactiveDays) parts.push(`Inactive ${filter.inactiveDays} days`);
    if (filter.platform === DevicePlatform.ANDROID) parts.push('Android');
    if (filter.platform === DevicePlatform.IOS) parts.push('iOS');
    if (filter.language === Language.ENGLISH) parts.push('English');
    if (filter.language === Language.ARABIC) parts.push('Arabic');
    if (filter.tutorialIncomplete) parts.push('Tutorial not finished');
    if (filter.notInCrew) parts.push('Not in a crew');

    const label = parts.join(' · ');
    return label.length > 180 ? `${label.slice(0, 177)}...` : label;
  }

  private normalizeImageUrl(value?: string): string | null {
    const image = value?.trim() ?? '';
    if (!image) return null;
    if (!/^https:\/\/\S+$/i.test(image)) {
      throw new BadRequestException('Image link must be a public https URL');
    }
    return image;
  }

  private lintCopy(campaign: CampaignRecord) {
    return {
      ntId: campaign.ntId ?? null,
      titleEn: campaign.titleEn,
      bodyEn: campaign.bodyEn,
      ctaEn: campaign.ctaEn ?? null,
      titleAr: campaign.titleAr,
      bodyAr: campaign.bodyAr,
      ctaAr: campaign.ctaAr ?? null,
    };
  }

  private previewFromCampaign(campaign: CampaignRecord): PreviewPushDto {
    return {
      audienceType: campaign.audienceType,
      playerIds: (campaign.playerIds ?? []).map((id) => String(id)),
      groupId: campaign.groupId ? String(campaign.groupId) : undefined,
      crewId: campaign.crewId ? String(campaign.crewId) : undefined,
      playerFilter: campaign.playerFilter
        ? {
            ranks: campaign.playerFilter.ranks ?? [],
            levelMin: campaign.playerFilter.levelMin ?? undefined,
            levelMax: campaign.playerFilter.levelMax ?? undefined,
            inactiveDays: campaign.playerFilter.inactiveDays ?? undefined,
            platform: campaign.playerFilter.platform ?? undefined,
            language: (campaign.playerFilter.language as Language) ?? undefined,
            tutorialIncomplete: campaign.playerFilter.tutorialIncomplete === true,
            notInCrew: campaign.playerFilter.notInCrew === true,
          }
        : undefined,
    };
  }

  private async bindTemplate(dto: CampaignBuilderDto) {
    const pair = await this.templateService.resolveReadyPair(dto.ntId, dto.variant);
    const data = this.normalizeContent({
      ...dto,
      titleEn: pair.english.title,
      bodyEn: pair.english.body,
      titleAr: pair.arabic.title,
      bodyAr: pair.arabic.body,
      deepLink: pair.english.deepLink || pair.arabic.deepLink || undefined,
      imageUrl: pair.english.imageUrl || pair.arabic.imageUrl || undefined,
    }).data;

    return {
      titleEn: pair.english.title,
      bodyEn: pair.english.body,
      titleAr: pair.arabic.title,
      bodyAr: pair.arabic.body,
      ctaEn: pair.english.cta,
      ctaAr: pair.arabic.cta,
      deepLink: pair.english.deepLink || pair.arabic.deepLink || null,
      imageUrl: pair.english.imageUrl || pair.arabic.imageUrl || null,
      ntId: pair.english.ntId,
      templateVariant: pair.english.variant,
      templateEnId: pair.english._id,
      templateArId: pair.arabic._id,
      scheduleMode: dto.scheduleMode ?? PushScheduleMode.ONCE,
      localTime: dto.localTime === true,
      holdoutPercent:
        dto.holdoutPercent === undefined || dto.holdoutPercent === null
          ? null
          : dto.holdoutPercent,
      data,
    };
  }

  private async auditCampaign(
    actor: string,
    action: string,
    campaign: CampaignRecord,
  ) {
    await this.auditRepo.create({
      actor,
      action,
      objectType: 'campaign',
      objectId: String(campaign._id),
      before: null,
      after: {
        id: String(campaign._id),
        ntId: campaign.ntId ?? null,
        templateVariant: campaign.templateVariant ?? null,
        status: campaign.status,
        audienceLabel: campaign.audienceLabel,
        scheduleMode: campaign.scheduleMode ?? PushScheduleMode.ONCE,
        localTime: campaign.localTime === true,
        holdoutPercent: campaign.holdoutPercent ?? null,
      },
    });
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
      imageUrl: this.normalizeImageUrl(dto.imageUrl),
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
      imageUrl: campaign.imageUrl ?? null,
      ctaEn: campaign.ctaEn ?? null,
      ctaAr: campaign.ctaAr ?? null,
      ntId: campaign.ntId ?? null,
      templateVariant: campaign.templateVariant ?? null,
      scheduleMode: campaign.scheduleMode ?? PushScheduleMode.ONCE,
      localTime: campaign.localTime === true,
      holdoutPercent: campaign.holdoutPercent ?? null,
      data: (campaign.data ?? []).map((entry) => ({
        key: entry.key,
        value: entry.value,
      })),
      audienceType: campaign.audienceType,
      playerIds: (campaign.playerIds ?? []).map((id) => String(id)),
      groupId: campaign.groupId ? String(campaign.groupId) : null,
      crewId: campaign.crewId ? String(campaign.crewId) : null,
      audienceLabel: campaign.audienceLabel,
      playerFilter: campaign.playerFilter
        ? {
            ranks: campaign.playerFilter.ranks ?? [],
            levelMin: campaign.playerFilter.levelMin ?? null,
            levelMax: campaign.playerFilter.levelMax ?? null,
            inactiveDays: campaign.playerFilter.inactiveDays ?? null,
            platform: campaign.playerFilter.platform ?? null,
            language: campaign.playerFilter.language ?? null,
            tutorialIncomplete: campaign.playerFilter.tutorialIncomplete === true,
            notInCrew: campaign.playerFilter.notInCrew === true,
          }
        : null,
      status: campaign.status,
      scheduledAt: campaign.scheduledAt ?? null,
      sentAt: campaign.sentAt ?? null,
      reviewComment: campaign.reviewComment ?? null,
      approvedAt: campaign.approvedAt ?? null,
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
