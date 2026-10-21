import { createHash } from 'node:crypto';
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
import { decideSend, PolicySettings } from './notification-policy';
import { findCatalogItem, isCapExempt } from './notification-catalog';
import { segmentMatch } from './notification-segments';
import { guardrailCategory } from './notification-guardrails';
import {
  PUSH_BATCH_SIZE,
  PUSH_LOCK_MS,
  PUSH_POLL_MS,
} from './push-notification.constants';
import { NotificationSendLogRepository } from './repositories/notification-send-log.repository';
import { NotificationSettingsRepository } from './repositories/notification-settings.repository';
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
  PushRepeat,
  PushScheduleMode,
} from './schemas/notification-campaign.schema';

const stableBucket = (userId: string, campaignId: string, salt: string) => {
  const hash = createHash('sha256')
    .update(`${salt}:${campaignId}:${userId}`)
    .digest();
  return hash.readUInt32BE(0) % 100;
};

const INVALID_FID_CODES = new Set([
  'messaging/installation-id-not-registered',
]);

type Batch = {
  done: boolean;
  recipients: PushRecipient[];
  advanceTo: string | null;
};

/** Template variants a campaign sends (variant B only when it has its own copy). */
const campaignVariants = (campaign: CampaignRecord): string[] =>
  [campaign.templateVariant, campaign.templateVariantB].filter(
    (variant): variant is string => !!variant,
  );

/** Transactional only when every variant it sends is (NT-018 win/refund). */
const campaignCapExempt = (campaign: CampaignRecord): boolean => {
  const variants = campaignVariants(campaign);
  return variants.length
    ? variants.every((variant) => isCapExempt(campaign.ntId ?? null, variant))
    : isCapExempt(campaign.ntId ?? null);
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
    private readonly settingsRepo: NotificationSettingsRepository,
    private readonly sendLogRepo: NotificationSendLogRepository,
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
        const settings = await this.settingsRepo.get();
        if (!settings.enabled) break;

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

        if (fresh.paused) {
          await this.campaignRepo.unlock(id);
          return;
        }

        if (fresh.cancelRequested) {
          await this.campaignRepo.finish(id, PushCampaignStatus.CANCELLED, null);
          return;
        }

        const block = await this.blockedReason(fresh);
        if (block === 'kill') {
          await this.campaignRepo.unlock(id);
          return;
        }
        if (block) {
          await this.campaignRepo.finish(
            id,
            PushCampaignStatus.CANCELLED,
            `Stopped because ${block} notifications are off`,
          );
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

  private async blockedReason(campaign: CampaignRecord): Promise<string | null> {
    const settings = await this.settingsRepo.get();
    if (!settings.enabled) return 'kill';

    const catalog = campaign.ntId ? findCatalogItem(campaign.ntId) : null;
    const category = guardrailCategory(catalog?.category);
    if (category && settings.categories?.[category] === false) return category;
    return null;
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

    if (campaign.audienceType === PushAudienceType.SEGMENT) {
      const match = segmentMatch(campaign.segmentId ?? '');
      if (!match) throw new Error('This segment cannot be sent');
      const recipients = await this.userService.findPushRecipientBatch({
        afterId,
        limit: PUSH_BATCH_SIZE,
        activeOnly: true,
        withToken: true,
        excludeAdmins: true,
        createdSince: match.createdSince ?? null,
        activityWindows: match.activityWindows,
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
    const gate = await this.gateRecipients(campaign, recipients);
    if (gate.usedFallbackZone) {
      await this.campaignRepo.markFallbackZone(String(campaign._id));
    }

    const languages = await this.gameSettingService.findLanguagesByUserIds(
      gate.allowed.map((recipient) => recipient.id),
    );

    const data = this.buildData(campaign);
    let success = 0;
    let failure = 0;
    const failures: PushFailure[] = [];
    const invalidIds: string[] = [];
    const catalog = campaign.ntId ? findCatalogItem(campaign.ntId) : null;
    const sentLogs: {
      recipient: PushRecipient;
      outcome: 'sent' | 'failed';
      firebaseCode: string | null;
    }[] = [];

    const sendGroup = async (
      group: PushRecipient[],
      title: string,
      body: string,
      imageUrl: string | null,
    ) => {
      if (!group.length) return;

      const result = await this.firebaseService.sendMulticast(
        group.map((recipient) => recipient.fid),
        title,
        body,
        data,
        String(campaign._id),
        imageUrl,
      );

      result.responses.forEach((response, index) => {
        const recipient = group[index];
        if (response.success) {
          success += 1;
          sentLogs.push({ recipient, outcome: 'sent', firebaseCode: null });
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
        sentLogs.push({ recipient, outcome: 'failed', firebaseCode: code });
      });
    };

    const campaignId = String(campaign._id);
    const split = campaign.splitPercent ?? 50;
    const hasVariantB = Boolean(campaign.titleEnB && campaign.templateVariantB);
    const enA: PushRecipient[] = [];
    const enB: PushRecipient[] = [];
    const arA: PushRecipient[] = [];
    const arB: PushRecipient[] = [];
    for (const recipient of gate.allowed) {
      const arabic = languages.get(recipient.id) === Language.ARABIC;
      const useB =
        hasVariantB && stableBucket(recipient.id, campaignId, 'variant') < split;
      if (arabic && useB) arB.push(recipient);
      else if (arabic) arA.push(recipient);
      else if (useB) enB.push(recipient);
      else enA.push(recipient);
    }

    await sendGroup(enA, campaign.titleEn, campaign.bodyEn, campaign.imageUrl ?? null);
    await sendGroup(
      arA,
      campaign.titleAr || campaign.titleEn,
      campaign.bodyAr || campaign.bodyEn,
      campaign.imageUrl ?? null,
    );
    if (hasVariantB) {
      await sendGroup(
        enB,
        campaign.titleEnB || campaign.titleEn,
        campaign.bodyEnB || campaign.bodyEn,
        campaign.imageUrlB || campaign.imageUrl || null,
      );
      await sendGroup(
        arB,
        campaign.titleArB || campaign.titleEnB || campaign.titleAr,
        campaign.bodyArB || campaign.bodyEnB || campaign.bodyAr,
        campaign.imageUrlB || campaign.imageUrl || null,
      );
    }

    const now = new Date();
    await this.sendLogRepo.insertMany([
      ...gate.skips.map((skip) => ({
        userId: skip.recipient.id,
        playerId: skip.recipient.playerId,
        ntId: campaign.ntId ?? null,
        category: catalog?.category ?? null,
        channel: catalog?.channel ?? 'Push',
        campaignId: String(campaign._id),
        outcome: 'skipped' as const,
        skipReason: skip.reason,
        firebaseCode: null,
        capExempt: campaignCapExempt(campaign),
        isTest: campaign.isTest === true,
        at: now,
      })),
      ...sentLogs.map((row) => ({
        userId: row.recipient.id,
        playerId: row.recipient.playerId,
        ntId: campaign.ntId ?? null,
        category: catalog?.category ?? null,
        channel: catalog?.channel ?? 'Push',
        campaignId: String(campaign._id),
        outcome: row.outcome,
        skipReason: null,
        firebaseCode: row.firebaseCode,
        capExempt: campaignCapExempt(campaign),
        isTest: campaign.isTest === true,
        at: now,
      })),
    ]);

    await this.campaignRepo.applyBatch(String(campaign._id), {
      lastUserId: advanceTo,
      success,
      failure,
      targeted: recipients.length,
      failures,
    });
    await this.userService.clearInvalidFids(invalidIds);
  }

  private async gateRecipients(campaign: CampaignRecord, recipients: PushRecipient[]) {
    if (campaign.isTest) {
      return { allowed: recipients, skips: [], usedFallbackZone: false };
    }

    const settings = await this.settingsRepo.get();
    const policy: PolicySettings = {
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
    };
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const history = await this.sendLogRepo.recentSent(
      recipients.map((recipient) => recipient.id),
      since,
    );
    const byUser = new Map<string, typeof history>();
    for (const row of history) {
      const bucket = byUser.get(row.userId) ?? [];
      bucket.push(row);
      byUser.set(row.userId, bucket);
    }

    const allowed: PushRecipient[] = [];
    const skips: { recipient: PushRecipient; reason: NonNullable<ReturnType<typeof decideSend>['skipReason']> }[] = [];
    let usedFallbackZone = false;
    const now = new Date();

    for (const recipient of recipients) {
      const holdout = campaign.holdoutPercent ?? 0;
      if (
        holdout > 0 &&
        stableBucket(recipient.id, String(campaign._id), 'holdout') < holdout
      ) {
        skips.push({ recipient, reason: 'holdout' });
        continue;
      }
      // No player timezone is stored yet, so quiet hours use the fallback zone.
      // Category opt-out arrives with the game preferences and is not on this record.
      const decision = decideSend(
        now,
        campaign.ntId ?? null,
        byUser.get(recipient.id) ?? [],
        policy,
        campaignVariants(campaign),
      );
      if (decision.usedFallbackZone) usedFallbackZone = true;
      if (decision.skipReason) skips.push({ recipient, reason: decision.skipReason });
      else allowed.push(recipient);
    }

    return { allowed, skips, usedFallbackZone };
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
      const skipped = await this.sendLogRepo.hasSkips(id);
      if (skipped && (current.failureCount ?? 0) === 0) {
        message = 'Players were skipped by the send policy. None were handed to Firebase.';
      } else {
        status = PushCampaignStatus.FAILED;
        message = 'No notifications were delivered';
      }
    }

    if (
      status === PushCampaignStatus.SENT &&
      (current.successCount ?? 0) > 0 &&
      current.scheduleMode === PushScheduleMode.RECURRING &&
      (current.repeatEvery === PushRepeat.DAY ||
        current.repeatEvery === PushRepeat.WEEK)
    ) {
      const days = current.repeatEvery === PushRepeat.WEEK ? 7 : 1;
      const next = new Date(current.scheduledAt ?? Date.now());
      next.setTime(next.getTime() + days * 24 * 60 * 60 * 1000);
      while (next.getTime() <= Date.now()) {
        next.setTime(next.getTime() + days * 24 * 60 * 60 * 1000);
      }
      await this.campaignRepo.scheduleNext(id, next);
      return;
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
