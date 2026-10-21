import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { isObjectIdOrHexString, Types } from 'mongoose';
import { CrewMemberService } from '@/modules/crew-member/crew-member.service';
import { CrewService } from '@/modules/crew/crew.service';
import { UserService } from '@/modules/user/user.service';
import { PushCountFilter, UserBrief } from '@/modules/user/types/user.type';
import { DevicePlatform, PlayerRankNo, UserAccStatus } from '@/modules/user/schemas/user.schema';
import { Language } from '@/types/common.type';
import {
  AUDIT_EXPORT_LIMIT,
  MAX_GROUP_MEMBERS,
  MAX_TEST_PHONES,
  PREVIEW_PLAYER_LIMIT,
  TEST_SENDS_PER_HOUR,
} from './push-notification.constants';
import { NotificationTemplateService } from './notification-template.service';
import { findCatalogItem, NOTIFICATION_CATALOG } from './notification-catalog';
import { defaultCategoryFlags, guardrailCategory } from './notification-guardrails';
import { isTimeZone, zoneClock } from './notification-policy';
import { findSegment, NOTIFICATION_SEGMENTS, segmentMatch } from './notification-segments';
import {
  applyTemplateVariables,
  lintCampaignCopy,
} from './notification-linter';
import { PushNotificationWorker } from './push-notification.worker';
import {
  AddGroupMembersDto,
  CampaignBuilderDto,
  CreateNotificationGroupDto,
  CreateTestPhoneDto,
  KillSwitchDto,
  PreviewPushDto,
  PushContentDto,
  PushPlayerFilterDto,
  SavePushDraftDto,
  SendPushDto,
  TestPushDto,
  UpdateGuardrailsDto,
  UpdateNotificationGroupDto,
  ApproveCampaignDto,
  RescheduleCampaignDto,
  ReturnCampaignDto,
} from './dto/push-notification.dto';
import { NotificationAuditRepository } from './repositories/notification-audit.repository';
import { AuditRecord } from './repositories/notification-audit.repository';
import { NotificationCampaignRepository } from './repositories/notification-campaign.repository';
import { CampaignRecord } from './repositories/notification-campaign.repository';
import { NotificationGroupMemberRepository } from './repositories/notification-group-member.repository';
import { NotificationSendLogRepository } from './repositories/notification-send-log.repository';
import { SEND_SKIP_REASONS } from './schemas/notification-send-log.schema';
import { NotificationSettingsRepository } from './repositories/notification-settings.repository';
import { SettingsRecord } from './repositories/notification-settings.repository';
import { NotificationTestPhoneRepository } from './repositories/notification-test-phone.repository';
import { NotificationGroupRepository } from './repositories/notification-group.repository';
import {
  NotificationCampaign,
  PushAudienceType,
  PushCampaignStatus,
  PushDataEntry,
  PushPlayerFilter,
  PushRepeat,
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
  segmentId: string | null;
  audienceLabel: string;
  playerFilter: PushPlayerFilter | null;
};

const emptyAudience = (
  audienceType: PushAudienceType,
  audienceLabel: string,
): AudienceSnapshot => ({
  audienceType,
  playerIds: [],
  groupId: null,
  crewId: null,
  segmentId: null,
  audienceLabel,
  playerFilter: null,
});

@Injectable()
export class PushNotificationService {
  constructor(
    private readonly groupRepo: NotificationGroupRepository,
    private readonly memberRepo: NotificationGroupMemberRepository,
    private readonly campaignRepo: NotificationCampaignRepository,
    private readonly templateService: NotificationTemplateService,
    private readonly auditRepo: NotificationAuditRepository,
    private readonly testPhoneRepo: NotificationTestPhoneRepository,
    private readonly settingsRepo: NotificationSettingsRepository,
    private readonly sendLogRepo: NotificationSendLogRepository,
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

    const idempotencyKey = dto.idempotencyKey || randomUUID();
    if (dto.idempotencyKey) {
      const existing = await this.campaignRepo.findByIdempotencyKey(dto.idempotencyKey);
      if (existing) {
        const names = await this.adminNames([String(existing.createdBy)]);
        return {
          message: 'Already submitted for review',
          data: this.toCampaignDoc(existing, names),
        };
      }
    }

    let created;
    try {
      created = await this.campaignRepo.create({
        ...payload,
        createdBy: new Types.ObjectId(actor),
        idempotencyKey,
        targetedCount: 0,
        successCount: 0,
        failureCount: 0,
        failures: [],
      });
    } catch (error: any) {
      if (error?.code === 11000 && dto.idempotencyKey) {
        const raced = await this.campaignRepo.findByIdempotencyKey(dto.idempotencyKey);
        if (raced) {
          const names = await this.adminNames([String(raced.createdBy)]);
          return {
            message: 'Already submitted for review',
            data: this.toCampaignDoc(raced, names),
          };
        }
      }
      throw error;
    }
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

    const templateEn = campaign.templateEnId
      ? await this.templateService.find(String(campaign.templateEnId)).catch(() => null)
      : null;
    const templateAr = campaign.templateArId
      ? await this.templateService.find(String(campaign.templateArId)).catch(() => null)
      : null;

    return {
      data: doc,
      lint: lintCampaignCopy(this.lintCopy(campaign)),
      audience: await this.preview(this.previewFromCampaign(campaign)),
      template: {
        titleEn: templateEn?.data?.title ?? campaign.titleEn,
        bodyEn: templateEn?.data?.body ?? campaign.bodyEn,
        titleAr: templateAr?.data?.title ?? campaign.titleAr,
        bodyAr: templateAr?.data?.body ?? campaign.bodyAr,
      },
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

    const audience = await this.preview(this.previewFromCampaign(campaign));
    const needsSecond = audience.audienceSize >= 100_000;
    const firstApprover = campaign.firstApprovedBy
      ? String(campaign.firstApprovedBy)
      : null;
    if (needsSecond && firstApprover === actor) {
      throw new BadRequestException(
        'A different Admin or Lead must give the second approval',
      );
    }
    if (needsSecond && !firstApprover) {
      const waiting = await this.campaignRepo.updateIfStatus(
        id,
        PushCampaignStatus.IN_REVIEW,
        {
          ...rendered,
          firstApprovedBy: new Types.ObjectId(actor),
        },
      );
      if (!waiting) {
        throw new ConflictException('This campaign is no longer in review');
      }
      await this.auditCampaign(actor, 'campaign.approve', waiting);
      const names = await this.adminNames([String(waiting.createdBy), actor]);
      return {
        message:
          'First approval recorded. A different Admin or Lead must approve this audience.',
        data: this.toCampaignDoc(waiting, names),
      };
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
        firstApprovedBy: needsSecond ? new Types.ObjectId(firstApprover!) : null,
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
        firstApprovedBy: null,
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
    const actor = this.adminId(adminId);
    const existing = await this.campaignRepo.findByIdempotencyKey(dto.idempotencyKey);
    if (existing) {
      const names = await this.adminNames([String(existing.createdBy)]);
      return {
        message: 'Test already accepted',
        data: this.toCampaignDoc(existing, names),
      };
    }

    const phone = await this.testPhoneRepo.findByUserId(dto.userId);
    if (!phone) {
      throw new BadRequestException(
        'Add this player to the team phone list before sending a test',
      );
    }

    const used = await this.campaignRepo.countTestsSince(
      actor,
      new Date(Date.now() - 60 * 60 * 1000),
    );
    if (used >= TEST_SENDS_PER_HOUR) {
      throw new BadRequestException(
        `Test sends are limited to ${TEST_SENDS_PER_HOUR} per hour`,
      );
    }

    const [player] = await this.userService.findBriefByIds([dto.userId]);
    if (!player) throw new NotFoundException('Player not found');
    if (player.accStatus !== UserAccStatus.ACTIVE) {
      throw new BadRequestException('Player account is not active');
    }
    if (!player.hasToken) {
      throw new BadRequestException('This player has no device registration');
    }

    const rendered = await this.renderReviewedCopy(
      dto.ntId,
      dto.variant,
      dto.variables ?? [],
    );

    try {
      const created = await this.campaignRepo.create({
        ...rendered,
        audienceType: PushAudienceType.PLAYERS,
        playerIds: [new Types.ObjectId(dto.userId)],
        groupId: null,
        crewId: null,
        audienceLabel: `Test: ${phone.label}`,
        playerFilter: null,
        status: PushCampaignStatus.SENDING,
        scheduledAt: null,
        createdBy: new Types.ObjectId(actor),
        isTest: true,
        idempotencyKey: dto.idempotencyKey,
        targetedCount: 0,
        successCount: 0,
        failureCount: 0,
        failures: [],
        cancelRequested: false,
      });
      this.worker.wake();
      await this.auditCampaign(actor, 'campaign.test', created);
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

  async listTestPhones(adminId?: string) {
    const actor = this.adminId(adminId);
    const phones = await this.testPhoneRepo.list();
    const briefs = await this.userService.findBriefByIds(
      phones.map((phone) => String(phone.userId)),
    );
    const byId = new Map(briefs.map((brief) => [brief.id, brief]));
    const used = await this.campaignRepo.countTestsSince(
      actor,
      new Date(Date.now() - 60 * 60 * 1000),
    );

    return {
      data: phones.map((phone) => {
        const player = byId.get(String(phone.userId));
        return {
          id: String(phone._id),
          userId: String(phone.userId),
          label: phone.label,
          playerId: player?.playerId ?? '',
          name: player ? this.personName(player) : 'Unknown player',
          hasToken: player?.hasToken === true,
          active: player?.accStatus === UserAccStatus.ACTIVE,
        };
      }),
      quota: { used, limit: TEST_SENDS_PER_HOUR },
    };
  }

  async addTestPhone(dto: CreateTestPhoneDto, adminId?: string) {
    const actor = this.adminId(adminId);
    const count = await this.testPhoneRepo.count();
    if (count >= MAX_TEST_PHONES) {
      throw new BadRequestException(
        `The team phone list holds at most ${MAX_TEST_PHONES} players`,
      );
    }

    const [player] = await this.userService.findBriefByIds([dto.userId]);
    if (!player) throw new NotFoundException('Player not found');
    if (player.accStatus !== UserAccStatus.ACTIVE) {
      throw new BadRequestException('Player account is not active');
    }

    const existing = await this.testPhoneRepo.findByUserId(dto.userId);
    if (existing) {
      throw new BadRequestException('This player is already on the team phone list');
    }

    try {
      const created = await this.testPhoneRepo.create({
        userId: dto.userId,
        label: dto.label.trim(),
        createdBy: actor,
      });
      await this.auditRepo.create({
        actor,
        action: 'testphone.add',
        objectType: 'test-phone',
        objectId: String(created._id),
        before: null,
        after: {
          userId: dto.userId,
          playerId: player.playerId,
          label: created.label,
        },
      });
      return { message: 'Team phone added' };
    } catch (error: any) {
      if (error?.code === 11000) {
        throw new BadRequestException('This player is already on the team phone list');
      }
      throw error;
    }
  }

  async removeTestPhone(id: string, adminId?: string) {
    const actor = this.adminId(adminId);
    const removed = await this.testPhoneRepo.deleteById(id);
    if (!removed) throw new NotFoundException('Team phone not found');
    await this.auditRepo.create({
      actor,
      action: 'testphone.remove',
      objectType: 'test-phone',
      objectId: String(removed._id),
      before: { userId: String(removed.userId), label: removed.label },
      after: null,
    });
    return { message: 'Team phone removed' };
  }

  async getGuardrails() {
    const settings = await this.settingsRepo.get();
    return { data: this.toSettingsDoc(settings) };
  }

  async setKillSwitch(dto: KillSwitchDto, adminId?: string) {
    const actor = this.adminId(adminId);
    const before = await this.settingsRepo.get();
    const updated = await this.settingsRepo.update({
      enabled: dto.enabled,
      updatedBy: new Types.ObjectId(actor),
    });
    await this.auditRepo.create({
      actor,
      action: 'killswitch',
      objectType: 'guardrails',
      objectId: String(updated._id),
      before: this.settingsSnapshot(before),
      after: { ...this.settingsSnapshot(updated), reason: dto.reason.trim() },
    });
    return {
      message: dto.enabled ? 'Sends are allowed' : 'All sends are stopped',
      data: this.toSettingsDoc(updated),
    };
  }

  async updateGuardrails(dto: UpdateGuardrailsDto, adminId?: string) {
    const actor = this.adminId(adminId);
    if (dto.weeklyCap < dto.dailyCap) {
      throw new BadRequestException('The weekly cap cannot be lower than the daily cap');
    }

    const ramadanStart = dto.ramadanStart ? new Date(dto.ramadanStart) : null;
    const ramadanEnd = dto.ramadanEnd ? new Date(dto.ramadanEnd) : null;
    if ((ramadanStart && !ramadanEnd) || (!ramadanStart && ramadanEnd)) {
      throw new BadRequestException('Enter both a Ramadan start and an end');
    }
    if (
      ramadanStart &&
      ramadanEnd &&
      (Number.isNaN(ramadanStart.getTime()) ||
        Number.isNaN(ramadanEnd.getTime()) ||
        ramadanEnd.getTime() < ramadanStart.getTime())
    ) {
      throw new BadRequestException('Ramadan end must be on or after the start');
    }

    const zone = dto.fallbackTimezone.trim();
    if (!isTimeZone(zone)) {
      throw new BadRequestException('Fallback timezone is not a known timezone');
    }
    const dropNight = this.optionalDate(dto.dropNight, 'Drop night');
    const seasonEnd = this.optionalDate(dto.seasonEnd, 'Season end');

    const before = await this.settingsRepo.get();
    const updated = await this.settingsRepo.update({
      categories: {
        Economy: dto.categories.Economy,
        Progression: dto.categories.Progression,
        LiveOps: dto.categories.LiveOps,
        Social: dto.categories.Social,
        Monetization: dto.categories.Monetization,
      },
      dailyCap: dto.dailyCap,
      weeklyCap: dto.weeklyCap,
      quietStart: dto.quietStart,
      quietEnd: dto.quietEnd,
      ramadanStart,
      ramadanEnd,
      ramadanWindowStart: dto.ramadanWindowStart,
      ramadanWindowEnd: dto.ramadanWindowEnd,
      fallbackTimezone: zone,
      dropNight,
      seasonEnd,
      updatedBy: new Types.ObjectId(actor),
    });
    await this.auditRepo.create({
      actor,
      action: 'guardrails.update',
      objectType: 'guardrails',
      objectId: String(updated._id),
      before: this.settingsSnapshot(before),
      after: { ...this.settingsSnapshot(updated), reason: dto.reason.trim() },
    });
    return {
      message: 'Guardrails saved',
      data: this.toSettingsDoc(updated),
    };
  }

  async searchAudit(
    actor: string | undefined,
    action: string | undefined,
    limit = 10,
    page = 0,
  ) {
    const safe = this.page(limit, page);
    const actorIds = await this.actorFilter(actor);
    if (actorIds && actorIds.length === 0) {
      return { data: [], total: 0, page: safe.page, limit: safe.limit };
    }
    const result = await this.auditRepo.search({
      actorIds,
      action: action?.trim() || undefined,
      limit: safe.limit,
      page: safe.page,
    });
    return {
      data: await this.toAuditDocs(result.data),
      total: result.total,
      page: safe.page,
      limit: safe.limit,
    };
  }

  async exportAudit(actor: string | undefined, action: string | undefined) {
    const actorIds = await this.actorFilter(actor);
    if (actorIds && actorIds.length === 0) {
      return { data: [], total: 0, truncated: false };
    }
    const rows = await this.auditRepo.export({
      actorIds,
      action: action?.trim() || undefined,
      limit: AUDIT_EXPORT_LIMIT,
    });
    const total = rows.length;
    return {
      data: await this.toAuditDocs(rows),
      total,
      truncated: total >= AUDIT_EXPORT_LIMIT,
    };
  }

  async listSegments() {
    return { data: NOTIFICATION_SEGMENTS };
  }

  async previewSegment(id: string) {
    const segment = findSegment(id.trim().toUpperCase());
    if (!segment) throw new NotFoundException('Segment not found');
    if (!segment.available) {
      return {
        data: {
          ...segment,
          count: null,
          players: [],
          note: 'Count unavailable. This rule needs data this admin database does not store.',
        },
      };
    }

    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const filter =
      segment.id === 'SG-01'
        ? { createdAt: { $gte: new Date(now - 3 * day) } }
        : {
            $or: [7, 14, 30].map((days) => ({
              updatedAt: {
                $gte: new Date(now - (days + 1) * day),
                $lt: new Date(now - days * day),
              },
            })),
          };
    const result = await this.userService.previewPlayers(filter, 20);
    return {
      data: {
        ...segment,
        count: result.count,
        // Admin Panel › Segments: a sample of 20 pseudonymised players, no names or ids.
        players: result.players.map((player) => ({
          ref: `P-${createHash('sha256').update(player.id).digest('hex').slice(0, 8)}`,
        })),
        note:
          segment.id === 'SG-05'
            ? 'Count uses the account update time, the same last-active signal as the campaign filter.'
            : null,
      },
    };
  }

  async listCalendar(from: string, to: string) {
    const range = this.dateRange(from, to);
    const rows = await this.campaignRepo.listInScheduleRange(range.from, range.to);
    const visible = rows.filter((row) => row.isTest !== true);
    const names = await this.adminNames(visible.map((row) => String(row.createdBy)));
    return { data: visible.map((row) => this.toCampaignDoc(row, names)) };
  }

  async rescheduleCampaign(id: string, dto: RescheduleCampaignDto, adminId?: string) {
    const actor = this.adminId(adminId);
    const current = await this.requireCampaign(id);
    if (
      current.status !== PushCampaignStatus.SCHEDULED &&
      current.status !== PushCampaignStatus.IN_REVIEW
    ) {
      throw new BadRequestException('Only a scheduled or in-review campaign can move');
    }
    if (!current.scheduledAt) {
      throw new BadRequestException('This campaign has no schedule to move');
    }

    const scheduledAt = this.parseSchedule(dto.scheduledAt, true);
    if (!scheduledAt) {
      throw new BadRequestException('Schedule time must be in the future');
    }

    const updated = await this.campaignRepo.reschedule(id, scheduledAt);
    if (!updated) {
      throw new ConflictException('This campaign can no longer be moved');
    }

    await this.auditRepo.create({
      actor,
      action: 'campaign.reschedule',
      objectType: 'campaign',
      objectId: id,
      before: { scheduledAt: current.scheduledAt, status: current.status },
      after: { scheduledAt, status: updated.status },
    });

    const names = await this.adminNames([String(updated.createdBy)]);
    const warning = await this.weeklyCapWarning(updated, scheduledAt);
    return {
      message: 'Moved back to review. Approval is required again.',
      warning,
      data: this.toCampaignDoc(updated, names),
    };
  }

  async listRunning() {
    const rows = await this.campaignRepo.listRunning();
    const names = await this.adminNames(rows.map((row) => String(row.createdBy)));
    return { data: rows.map((row) => this.toCampaignDoc(row, names, true)) };
  }

  async pauseCampaign(id: string) {
    const current = await this.requireCampaign(id);
    if (current.isTest) {
      throw new BadRequestException('A test send cannot be paused');
    }
    if (
      current.status !== PushCampaignStatus.SCHEDULED &&
      current.status !== PushCampaignStatus.SENDING
    ) {
      throw new BadRequestException('Only a scheduled or sending campaign can be paused');
    }
    const updated = await this.campaignRepo.setPaused(id, true);
    if (!updated) {
      throw new ConflictException('This campaign is already paused or has finished');
    }
    const names = await this.adminNames([String(updated.createdBy)]);
    return {
      message: 'Paused. The next batch will wait until you resume.',
      data: this.toCampaignDoc(updated, names, true),
    };
  }

  async resumeCampaign(id: string) {
    const settings = await this.settingsRepo.get();
    if (settings.enabled === false) {
      throw new BadRequestException(
        'Sends are stopped. Turn the kill switch back on before resuming.',
      );
    }
    const current = await this.requireCampaign(id);
    if (current.paused !== true) {
      throw new BadRequestException('This campaign is not paused');
    }
    if (
      current.status !== PushCampaignStatus.SCHEDULED &&
      current.status !== PushCampaignStatus.SENDING
    ) {
      throw new BadRequestException('A finished campaign cannot be resumed');
    }
    const updated = await this.campaignRepo.setPaused(id, false);
    if (!updated) {
      throw new ConflictException('This campaign can no longer be resumed');
    }
    this.worker.wake();
    const names = await this.adminNames([String(updated.createdBy)]);
    return {
      message: 'Resumed',
      data: this.toCampaignDoc(updated, names, true),
    };
  }

  async listMeasured() {
    const rows = await this.campaignRepo.recentMeasured(50);
    const names = await this.adminNames(rows.map((row) => String(row.createdBy)));
    return { data: rows.map((row) => this.toCampaignDoc(row, names)) };
  }

  async scorecard(id: string) {
    const campaign = await this.requireCampaign(id);
    if (campaign.isTest) {
      throw new BadRequestException('Test sends are left out of scorecards');
    }
    const skips = await this.sendLogRepo.skippedForCampaign(id);
    const skipped = Object.fromEntries(
      SEND_SKIP_REASONS.map((reason) => [reason, skips[reason] ?? 0]),
    );
    return {
      data: {
        id: String(campaign._id),
        titleEn: campaign.titleEn,
        ntId: campaign.ntId ?? null,
        status: campaign.status,
        audienceLabel: campaign.audienceLabel,
        targeted: campaign.targetedCount ?? 0,
        accepted: campaign.successCount ?? 0,
        failed: campaign.failureCount ?? 0,
        skipped,
        usedFallbackZone: campaign.usedFallbackZone === true,
        opened: null,
        deepLinkLanded: null,
        conversion: null,
        holdoutUplift: null,
      },
    };
  }

  async categoryHealth() {
    const [settings, sends, quietHourSkips] = await Promise.all([
      this.settingsRepo.get(),
      this.sendLogRepo.categorySends(),
      this.sendLogRepo.quietHourSkips(),
    ]);
    const sentByCategory = new Map(sends.map((row) => [row.category, row.sent]));
    const categories: string[] = [];
    for (const item of NOTIFICATION_CATALOG) {
      if (!categories.includes(item.category)) categories.push(item.category);
    }
    const flags = { ...defaultCategoryFlags(), ...settings.categories };
    const sendsAllowed = settings.enabled !== false;

    return {
      data: {
        sendsAllowed,
        quietHourSkips,
        optInRate: null,
        optOutRate: null,
        categories: categories.map((category) => {
          const guard = guardrailCategory(category);
          const categoryOn = guard ? flags[guard] !== false : true;
          return {
            category,
            sent: sentByCategory.get(category) ?? 0,
            killSwitch: !sendsAllowed || !categoryOn ? 'off' : guard ? 'on' : 'none',
          };
        }),
      },
    };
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
      templateVariantB: source.templateVariantB ?? null,
      titleEnB: source.titleEnB ?? null,
      bodyEnB: source.bodyEnB ?? null,
      titleArB: source.titleArB ?? null,
      bodyArB: source.bodyArB ?? null,
      ctaEnB: source.ctaEnB ?? null,
      ctaArB: source.ctaArB ?? null,
      imageUrlB: source.imageUrlB ?? null,
      splitPercent: source.splitPercent ?? null,
      templateEnId: source.templateEnId ?? null,
      templateArId: source.templateArId ?? null,
      scheduleMode: source.scheduleMode ?? PushScheduleMode.ONCE,
      repeatEvery: source.repeatEvery ?? null,
      localTime: source.localTime === true,
      holdoutPercent: source.holdoutPercent ?? null,
      data: source.data,
      audienceType: source.audienceType,
      playerIds: source.playerIds,
      groupId: source.groupId,
      crewId: source.crewId,
      segmentId: source.segmentId ?? null,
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

    const closeNow =
      current.status !== PushCampaignStatus.SENDING || current.paused === true;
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
    if (dto.audienceType === PushAudienceType.SEGMENT) {
      const segment = findSegment((dto.segmentId ?? '').toUpperCase());
      if (!segment) throw new BadRequestException('Choose a segment');
      const match = segmentMatch(segment.id);
      if (!match) {
        return {
          audienceSize: 0,
          deliverable: 0,
          avgPushesToday: null,
          avgPushesWeek: null,
        };
      }
      const base: PushCountFilter = {
        activeOnly: true,
        withToken: false,
        excludeAdmins: true,
        createdSince: match.createdSince ?? null,
        activityWindows: match.activityWindows,
      };
      const [audienceSize, deliverable] = await Promise.all([
        this.userService.countForPush(base),
        this.userService.countForPush({ ...base, withToken: true }),
      ]);
      return this.withAverages({ audienceSize, deliverable }, base);
    }

    if (dto.audienceType === PushAudienceType.ALL_ACTIVE) {
      const base: PushCountFilter = {
        activeOnly: true,
        withToken: false,
        excludeAdmins: true,
      };
      const [audienceSize, deliverable] = await Promise.all([
        this.userService.countForPush(base),
        this.userService.countForPush({ ...base, withToken: true }),
      ]);
      return this.withAverages({ audienceSize, deliverable }, base);
    }

    if (dto.audienceType === PushAudienceType.PLAYERS) {
      const ids = [...new Set(dto.playerIds ?? [])];
      const deliverable = await this.userService.countForPush({
        userIds: ids,
        activeOnly: true,
        withToken: true,
        excludeAdmins: false,
      });
      return this.withAverages(
        { audienceSize: ids.length, deliverable },
        { userIds: ids, activeOnly: true, withToken: false, excludeAdmins: false },
      );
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
      return this.withAverages(
        { audienceSize: userIds.length, deliverable },
        { userIds, activeOnly: true, withToken: false, excludeAdmins: false },
      );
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
      return this.withAverages(
        {
          audienceSize,
          deliverable,
          players: players.map((player) => ({
            playerId: player.playerId,
            firstName: player.firstName,
            lastName: player.lastName,
            hasToken: player.hasToken,
          })),
        },
        { ...base, withToken: false },
      );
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
    return this.withAverages(
      { audienceSize: userIds.length, deliverable },
      { userIds, activeOnly: true, withToken: false, excludeAdmins: false },
    );
  }

  private async withAverages(
    preview: Omit<PushPreview, 'avgPushesToday' | 'avgPushesWeek'>,
    filter: PushCountFilter,
  ): Promise<PushPreview> {
    if (preview.audienceSize === 0 || preview.audienceSize > 5000) {
      return { ...preview, avgPushesToday: null, avgPushesWeek: null };
    }
    const ids = filter.userIds ?? (await this.userService.listPushIds(filter, 5000));
    if (ids.length === 0 || ids.length > 5000) {
      return { ...preview, avgPushesToday: null, avgPushesWeek: null };
    }
    const settings = await this.settingsRepo.get();
    const zone = isTimeZone(settings.fallbackTimezone || '')
      ? settings.fallbackTimezone
      : 'Asia/Riyadh';
    const clock = zoneClock(new Date(), zone);
    const [today, week] = await Promise.all([
      this.sendLogRepo.countNonExempt(ids, clock.dayStart),
      this.sendLogRepo.countNonExempt(ids, clock.weekStart),
    ]);
    const round = (count: number) => Math.round((count / preview.audienceSize) * 10) / 10;
    return {
      ...preview,
      avgPushesToday: round(today),
      avgPushesWeek: round(week),
    };
  }

  private async optionalAudience(dto: SavePushDraftDto): Promise<AudienceSnapshot> {
    if (dto.audienceType === undefined || dto.audienceType === null) {
      return emptyAudience(PushAudienceType.PLAYERS, 'Draft');
    }

    if (dto.audienceType === PushAudienceType.FILTER && !this.hasFilter(dto.playerFilter)) {
      return emptyAudience(PushAudienceType.FILTER, 'Filtered players');
    }

    if (
      dto.audienceType === PushAudienceType.PLAYERS &&
      !(dto.playerIds && dto.playerIds.length)
    ) {
      return emptyAudience(PushAudienceType.PLAYERS, 'Selected players');
    }

    if (dto.audienceType === PushAudienceType.GROUP && !dto.groupId) {
      return emptyAudience(PushAudienceType.GROUP, 'Group');
    }

    if (dto.audienceType === PushAudienceType.CREW && !dto.crewId) {
      return emptyAudience(PushAudienceType.CREW, 'Crew');
    }

    if (dto.audienceType === PushAudienceType.SEGMENT && !dto.segmentId) {
      return emptyAudience(PushAudienceType.SEGMENT, 'Segment');
    }

    return this.requireAudience({
      audienceType: dto.audienceType,
      playerIds: dto.playerIds,
      groupId: dto.groupId,
      crewId: dto.crewId,
      playerFilter: dto.playerFilter,
      segmentId: dto.segmentId,
    });
  }

  private async requireAudience(dto: {
    audienceType: PushAudienceType;
    playerIds?: string[];
    groupId?: string;
    crewId?: string;
    playerFilter?: PushPlayerFilterDto;
    segmentId?: string;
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
        ...emptyAudience(PushAudienceType.PLAYERS, label),
        playerIds: unique.map((id) => new Types.ObjectId(id)),
      };
    }

    if (dto.audienceType === PushAudienceType.GROUP) {
      const group = await this.requireGroup(dto.groupId!);
      const count = await this.memberRepo.count(String(group._id));
      if (count === 0) {
        throw new BadRequestException('This group has no players');
      }
      return {
        ...emptyAudience(PushAudienceType.GROUP, group.name),
        groupId: group._id,
      };
    }

    if (dto.audienceType === PushAudienceType.CREW) {
      const crew = await this.crewService.getSummary(dto.crewId!);
      const members = await this.crewMemberService.findAllUserIds(crew.id);
      if (!members.length) {
        throw new BadRequestException('This crew has no players');
      }
      return {
        ...emptyAudience(PushAudienceType.CREW, crew.name),
        crewId: new Types.ObjectId(crew.id),
      };
    }

    if (dto.audienceType === PushAudienceType.SEGMENT) {
      const segment = findSegment((dto.segmentId ?? '').toUpperCase());
      if (!segment) throw new BadRequestException('Choose a segment');
      if (!segment.available) {
        throw new BadRequestException(
          'This segment has no count yet, so it cannot be sent',
        );
      }
      const counted = await this.preview({
        audienceType: PushAudienceType.SEGMENT,
        segmentId: segment.id,
      });
      if (counted.audienceSize === 0) {
        throw new BadRequestException('No active players are in this segment');
      }
      return {
        ...emptyAudience(PushAudienceType.SEGMENT, `${segment.id} ${segment.name}`),
        segmentId: segment.id,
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
        ...emptyAudience(PushAudienceType.FILTER, this.filterLabel(playerFilter)),
        playerFilter,
      };
    }

    return emptyAudience(PushAudienceType.ALL_ACTIVE, 'All active users');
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
      segmentId: campaign.segmentId ?? undefined,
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

  private async renderReviewedCopy(
    ntId: string,
    variant: string,
    variables: { key: string; value: string }[],
  ) {
    const bound = await this.bindTemplate({
      ntId,
      variant,
      titleEn: 'x',
      bodyEn: 'x',
      titleAr: 'x',
      bodyAr: 'x',
    });
    const values: Record<string, string> = {};
    for (const entry of variables) values[entry.key] = entry.value.trim();

    const rendered = {
      titleEn: applyTemplateVariables(bound.titleEn, values).trim(),
      bodyEn: applyTemplateVariables(bound.bodyEn, values).trim(),
      ctaEn: applyTemplateVariables(bound.ctaEn ?? '', values).trim() || null,
      titleAr: applyTemplateVariables(bound.titleAr, values).trim(),
      bodyAr: applyTemplateVariables(bound.bodyAr, values).trim(),
      ctaAr: applyTemplateVariables(bound.ctaAr ?? '', values).trim() || null,
    };

    if (rendered.titleEn.length > 120 || rendered.titleAr.length > 120) {
      throw new BadRequestException(
        'A title is longer than 120 characters after filling variables',
      );
    }
    if (rendered.bodyEn.length > 500 || rendered.bodyAr.length > 500) {
      throw new BadRequestException(
        'A body is longer than 500 characters after filling variables',
      );
    }
    if ((rendered.ctaEn?.length ?? 0) > 40 || (rendered.ctaAr?.length ?? 0) > 40) {
      throw new BadRequestException(
        'A button label is longer than 40 characters after filling variables',
      );
    }

    const issues = lintCampaignCopy({ ntId: bound.ntId, ...rendered });
    if (issues.length) throw new BadRequestException(issues[0].message);
    return { ...bound, ...rendered };
  }

  private toSettingsDoc(settings: SettingsRecord) {
    return {
      enabled: settings.enabled !== false,
      categories: { ...defaultCategoryFlags(), ...settings.categories },
      dailyCap: settings.dailyCap ?? 2,
      weeklyCap: settings.weeklyCap ?? 6,
      quietStart: settings.quietStart || '23:00',
      quietEnd: settings.quietEnd || '09:00',
      ramadanStart: settings.ramadanStart ?? null,
      ramadanEnd: settings.ramadanEnd ?? null,
      ramadanWindowStart: settings.ramadanWindowStart || '19:30',
      ramadanWindowEnd: settings.ramadanWindowEnd || '23:30',
      fallbackTimezone: settings.fallbackTimezone || 'Asia/Riyadh',
      dropNight: settings.dropNight ?? null,
      seasonEnd: settings.seasonEnd ?? null,
      capsEnforced: true,
      quietHoursEnforced: true,
      ramadanEnforced: true,
    };
  }

  private settingsSnapshot(settings: SettingsRecord) {
    const doc = this.toSettingsDoc(settings);
    return {
      enabled: doc.enabled,
      categories: doc.categories,
      dailyCap: doc.dailyCap,
      weeklyCap: doc.weeklyCap,
      quietStart: doc.quietStart,
      quietEnd: doc.quietEnd,
      ramadanStart: doc.ramadanStart,
      ramadanEnd: doc.ramadanEnd,
      ramadanWindowStart: doc.ramadanWindowStart,
      ramadanWindowEnd: doc.ramadanWindowEnd,
      fallbackTimezone: doc.fallbackTimezone,
      dropNight: doc.dropNight,
      seasonEnd: doc.seasonEnd,
    };
  }

  private async actorFilter(actor: string | undefined): Promise<string[] | undefined> {
    const text = actor?.trim();
    if (!text) return undefined;
    if (isObjectIdOrHexString(text)) return [text];
    const found = await this.userService.search(text, 50, 0);
    return found.data.map((user) => user.id);
  }

  private async toAuditDocs(rows: AuditRecord[]) {
    const names = await this.adminNames(rows.map((row) => String(row.actor)));
    return rows.map((row) => ({
      id: String(row._id),
      actorId: String(row.actor),
      actorName: names.get(String(row.actor)) ?? 'Unknown',
      action: row.action,
      objectType: row.objectType,
      objectId: row.objectId,
      before: row.before ?? null,
      after: row.after ?? null,
      createdAt: row.createdAt ?? null,
    }));
  }

  private async bindTemplate(dto: CampaignBuilderDto) {
    const pair = await this.templateService.resolveReadyPair(dto.ntId, dto.variant);
    const variantB = dto.variantB?.trim().toUpperCase();
    const pairB =
      variantB && variantB !== dto.variant.toUpperCase()
        ? await this.templateService.resolveReadyPair(dto.ntId, variantB)
        : null;
    if (dto.scheduleMode === PushScheduleMode.RECURRING && !dto.repeatEvery) {
      throw new BadRequestException('Choose a daily or weekly repeat');
    }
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
      templateVariantB: pairB?.english.variant ?? null,
      titleEnB: pairB?.english.title ?? null,
      bodyEnB: pairB?.english.body ?? null,
      titleArB: pairB?.arabic.title ?? null,
      bodyArB: pairB?.arabic.body ?? null,
      ctaEnB: pairB?.english.cta ?? null,
      ctaArB: pairB?.arabic.cta ?? null,
      imageUrlB: pairB?.english.imageUrl || pairB?.arabic.imageUrl || null,
      splitPercent: pairB ? (dto.splitPercent ?? 50) : null,
      templateEnId: pair.english._id,
      templateArId: pair.arabic._id,
      scheduleMode: dto.scheduleMode ?? PushScheduleMode.ONCE,
      repeatEvery:
        dto.scheduleMode === PushScheduleMode.RECURRING
          ? (dto.repeatEvery ?? null)
          : null,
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

  private optionalDate(value: string | null | undefined, label: string): Date | null {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`${label} is invalid`);
    }
    return date;
  }

  private dateRange(from: string, to: string) {
    const start = new Date(from);
    const end = new Date(to);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      throw new BadRequestException('Calendar range is invalid');
    }
    return { from: start, to: end };
  }

  private async weeklyCapWarning(campaign: CampaignRecord, scheduledAt: Date) {
    const settings = await this.settingsRepo.get();
    const zone = isTimeZone(settings.fallbackTimezone || '')
      ? settings.fallbackTimezone
      : 'Asia/Riyadh';
    const clock = zoneClock(scheduledAt, zone);
    const weekEnd = new Date(clock.weekStart.getTime() + 7 * 24 * 60 * 60 * 1000);
    const others = await this.campaignRepo.countScheduledInRange(
      clock.weekStart,
      weekEnd,
      String(campaign._id),
    );
    const cap = settings.weeklyCap ?? 6;
    if (!(await this.audienceIsLarge(campaign)) || others + 1 <= cap) return null;
    return `This send plus ${others} other sends already on the calendar that week would pass the weekly cap of ${cap}. The worker still skips a player who is over the cap.`;
  }

  private async audienceIsLarge(campaign: CampaignRecord) {
    if (campaign.audienceType === PushAudienceType.ALL_ACTIVE) return true;
    try {
      const result = await this.preview({
        audienceType: campaign.audienceType,
        playerIds: (campaign.playerIds ?? []).map((id) => String(id)),
        groupId: campaign.groupId ? String(campaign.groupId) : undefined,
        crewId: campaign.crewId ? String(campaign.crewId) : undefined,
        playerFilter: (campaign.playerFilter ?? undefined) as PreviewPushDto['playerFilter'],
      });
      return result.audienceSize >= 1000;
    } catch {
      return false;
    }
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
      templateVariantB: campaign.templateVariantB ?? null,
      splitPercent: campaign.splitPercent ?? null,
      scheduleMode: campaign.scheduleMode ?? PushScheduleMode.ONCE,
      repeatEvery: campaign.repeatEvery ?? null,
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
      segmentId: campaign.segmentId ?? null,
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
      firstApprovedBy: campaign.firstApprovedBy
        ? String(campaign.firstApprovedBy)
        : null,
      createdBy: String(campaign.createdBy),
      createdByName: names.get(String(campaign.createdBy)) ?? '',
      targetedCount: campaign.targetedCount ?? 0,
      successCount: campaign.successCount ?? 0,
      failureCount: campaign.failureCount ?? 0,
      isTest: campaign.isTest ?? false,
      paused: campaign.paused === true,
      usedFallbackZone: campaign.usedFallbackZone === true,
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
