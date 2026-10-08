import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { Language } from '@/types/common.type';
import { CrewMemberService } from '@/modules/crew-member/crew-member.service';
import { GameSettingService } from '@/modules/game-setting/game-setting.service';
import { UserService } from '@/modules/user/user.service';
import { PushRecipient } from '@/modules/user/types/user.type';
import { FirebaseService } from '@/modules/firebase/firebase.service';
import {
  PUSH_BATCH_SIZE,
  PUSH_LOCK_MS,
  PUSH_POLL_MS,
} from './push-notification.constants';
import {
  CampaignRecord,
  NotificationCampaignRepository,
} from './repositories/notification-campaign.repository';
import { NotificationGroupMemberRepository } from './repositories/notification-group-member.repository';
import {
  PushAudienceType,
  PushCampaignStatus,
  PushFailure,
  PushPlayerFilter,
} from './schemas/notification-campaign.schema';

const INVALID_FID_CODES = new Set([
  'messaging/installation-id-not-registered',
]);

type Batch = {
  done: boolean;
  recipients: PushRecipient[];
  advanceTo: string | null;
};

@Injectable()
export class PushNotificationWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PushNotificationWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private pending = false;

  constructor(
    private readonly campaignRepo: NotificationCampaignRepository,
    private readonly memberRepo: NotificationGroupMemberRepository,
    private readonly userService: UserService,
    private readonly gameSettingService: GameSettingService,
    private readonly crewMemberService: CrewMemberService,
    private readonly firebaseService: FirebaseService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => this.wake(), PUSH_POLL_MS);
    this.wake();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  wake() {
    if (this.running) {
      this.pending = true;
      return;
    }
    void this.tick();
  }

  private async tick() {
    if (this.running) return;
    this.running = true;

    try {
      do {
        this.pending = false;
        const campaign = await this.campaignRepo.claimNext(
          new Date(Date.now() - PUSH_LOCK_MS),
        );
        if (!campaign) break;
        await this.process(campaign);
      } while (true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Push worker tick failed: ${message}`);
    } finally {
      this.running = false;
      if (this.pending) {
        this.pending = false;
        this.wake();
      }
    }
  }

  private async process(campaign: CampaignRecord) {
    const id = String(campaign._id);

    try {
      if (!this.firebaseService.isReady()) {
        await this.campaignRepo.finish(
          id,
          PushCampaignStatus.FAILED,
          'Firebase is not configured',
        );
        return;
      }

      for (let step = 0; step < 10000; step += 1) {
        const fresh = await this.campaignRepo.findById(id);
        if (!fresh) return;

        if (fresh.cancelRequested) {
          await this.campaignRepo.finish(id, PushCampaignStatus.CANCELLED, null);
          return;
        }

        const batch = await this.nextBatch(fresh);
        if (batch.done) {
          await this.finishFromCounts(id);
          return;
        }

        if (!batch.recipients.length) {
          await this.campaignRepo.advance(id, batch.advanceTo!);
          continue;
        }

        await this.dispatch(fresh, batch.recipients, batch.advanceTo!);
      }

      await this.campaignRepo.unlock(id);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Push send failed';
      this.logger.error(`Campaign ${id} failed: ${message}`);
      await this.campaignRepo.finish(id, PushCampaignStatus.FAILED, message);
    }
  }

  private async nextBatch(campaign: CampaignRecord): Promise<Batch> {
    const afterId = campaign.lastUserId ? String(campaign.lastUserId) : null;

    if (
      campaign.audienceType === PushAudienceType.GROUP ||
      campaign.audienceType === PushAudienceType.CREW
    ) {
      const memberIds =
        campaign.audienceType === PushAudienceType.GROUP
          ? await this.memberRepo.findUserIdsAfter(
              String(campaign.groupId),
              afterId,
              PUSH_BATCH_SIZE,
            )
          : await this.crewMemberService.findUserIdsAfter(
              String(campaign.crewId),
              afterId,
              PUSH_BATCH_SIZE,
            );

      if (!memberIds.length) {
        return { done: true, recipients: [], advanceTo: null };
      }

      const recipients = await this.userService.findPushRecipientsByIds(memberIds);
      return {
        done: false,
        recipients,
        advanceTo: memberIds[memberIds.length - 1],
      };
    }

    if (
      campaign.audienceType === PushAudienceType.FILTER &&
      !campaign.playerFilter
    ) {
      throw new Error('This filtered notification has no filters');
    }

    const filtered =
      campaign.audienceType === PushAudienceType.FILTER
        ? this.filterQuery(campaign.playerFilter)
        : null;

    const recipients = await this.userService.findPushRecipientBatch({
      userIds:
        campaign.audienceType === PushAudienceType.PLAYERS
          ? campaign.playerIds.map((playerId) => String(playerId))
          : undefined,
      afterId,
      limit: PUSH_BATCH_SIZE,
      activeOnly: true,
      withToken: true,
      excludeAdmins:
        campaign.audienceType === PushAudienceType.ALL_ACTIVE ||
        campaign.audienceType === PushAudienceType.FILTER,
      ...(filtered ?? {}),
    });

    if (!recipients.length) {
      return { done: true, recipients: [], advanceTo: null };
    }

    return {
      done: false,
      recipients,
      advanceTo: recipients[recipients.length - 1].id,
    };
  }

  private async dispatch(
    campaign: CampaignRecord,
    recipients: PushRecipient[],
    advanceTo: string,
  ) {
    const languages = await this.gameSettingService.findLanguagesByUserIds(
      recipients.map((recipient) => recipient.id),
    );
    const english: PushRecipient[] = [];
    const arabic: PushRecipient[] = [];

    for (const recipient of recipients) {
      if (languages.get(recipient.id) === Language.ARABIC) arabic.push(recipient);
      else english.push(recipient);
    }

    const data = this.buildData(campaign);
    let success = 0;
    let failure = 0;
    const failures: PushFailure[] = [];
    const invalidIds: string[] = [];

    const sendGroup = async (
      group: PushRecipient[],
      title: string,
      body: string,
    ) => {
      if (!group.length) return;

      const result = await this.firebaseService.sendMulticast(
        group.map((recipient) => recipient.fid),
        title,
        body,
        data,
        String(campaign._id),
        campaign.imageUrl,
      );

      result.responses.forEach((response, index) => {
        const recipient = group[index];
        if (response.success) {
          success += 1;
          return;
        }

        failure += 1;
        const code = response.error?.code ?? 'unknown';
        if (INVALID_FID_CODES.has(code)) invalidIds.push(recipient.id);
        failures.push({
          userId: new Types.ObjectId(recipient.id),
          playerId: recipient.playerId,
          reason: response.error?.message ?? code,
        });
      });
    };

    await sendGroup(english, campaign.titleEn, campaign.bodyEn);
    await sendGroup(
      arabic,
      campaign.titleAr || campaign.titleEn,
      campaign.bodyAr || campaign.bodyEn,
    );

    await this.campaignRepo.applyBatch(String(campaign._id), {
      lastUserId: advanceTo,
      success,
      failure,
      targeted: recipients.length,
      failures,
    });
    await this.userService.clearInvalidFids(invalidIds);
  }

  private buildData(campaign: CampaignRecord): Record<string, string> {
    const data: Record<string, string> = {
      campaignId: String(campaign._id),
    };

    for (const entry of campaign.data ?? []) {
      if (!entry?.key) continue;
      data[entry.key] = String(entry.value ?? '');
    }

    if (campaign.deepLink) data.deepLink = campaign.deepLink;
    return data;
  }

  private async finishFromCounts(id: string) {
    const current = await this.campaignRepo.findById(id);
    if (!current) return;

    let status = PushCampaignStatus.SENT;
    let message: string | null = null;

    if ((current.targetedCount ?? 0) === 0) {
      message = 'No active players with a device registration';
    } else if ((current.successCount ?? 0) === 0) {
      status = PushCampaignStatus.FAILED;
      message = 'No notifications were delivered';
    }

    await this.campaignRepo.finish(id, status, message);
  }

  private filterQuery(filter: PushPlayerFilter | null | undefined) {
    if (!filter) return {};
    return {
      ranks: filter.ranks ?? [],
      levelMin: filter.levelMin ?? null,
      levelMax: filter.levelMax ?? null,
      inactiveBefore: filter.inactiveDays
        ? new Date(Date.now() - filter.inactiveDays * 24 * 60 * 60 * 1000)
        : null,
      platform: filter.platform ?? null,
      language: filter.language ?? null,
      tutorialIncomplete: filter.tutorialIncomplete === true,
      notInCrew: filter.notInCrew === true,
    };
  }
}
