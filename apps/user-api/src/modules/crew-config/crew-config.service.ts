import { Inject, Injectable, OnModuleInit, forwardRef } from '@nestjs/common';
import { CrewConfigRepository } from './repositories/crew-config.repository';
import { DEFAULT_CREW_CONFIG } from './defaults/default-crew-config';
import { CrewConfigView } from './types/crew-config.type';
import { CrewConfig } from './schemas/crew-config.schema';
import { MongoEntity } from '@/types/common.type';
import { RedisService } from '../redis/redis.service';

const ACTIVE_CACHE_KEY = 'crewConfig:active';

@Injectable()
export class CrewConfigService implements OnModuleInit {
  constructor(
    private readonly configRepo: CrewConfigRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  /** Seeds the default document when the collection is empty. */
  async onModuleInit() {
    try {
      const existing = await this.configRepo.findOne();
      if (!existing) {
        await this.configRepo.create(DEFAULT_CREW_CONFIG);
        return;
      }

      const filled = await this.configRepo.backfillMemberSeasonRankXpCap(
        DEFAULT_CREW_CONFIG.memberSeasonRankXpCap,
      );
      if (filled > 0) {
        await this.redisService.del(ACTIVE_CACHE_KEY);
      }
    } catch (error) {
      console.log('CrewConfig bootstrap failed:', error);
    }
  }

  /** Emblem ids from the active crew config. Empty when no config is active. */
  async getActiveEmblemIds(): Promise<{ data: { emblemIds: number[] } }> {
    const rules = await this.getActive();
    return { data: { emblemIds: rules?.emblemIds ?? [] } };
  }

  /** Active rules used by crew create and update. */
  async getActive(): Promise<CrewConfigView | null> {
    const cached = await this.redisService.get(ACTIVE_CACHE_KEY);
    if (cached) {
      // A view cached before the request / invite limits existed has no limits.
      return withLimitDefaults(JSON.parse(cached) as CrewConfigView);
    }

    const doc = await this.configRepo.findActive();
    if (!doc) return null;

    const view = this.toView(doc);
    await this.redisService.set(ACTIVE_CACHE_KEY, view);
    return view;
  }

  private toView(doc: MongoEntity<CrewConfig> | CrewConfig): CrewConfigView {
    const row = doc as MongoEntity<CrewConfig>;
    return {
      id: String(row._id),
      status: row.status,
      maxMembers: row.maxMembers,
      memberSeasonRankXpCap:
        row.memberSeasonRankXpCap ?? DEFAULT_CREW_CONFIG.memberSeasonRankXpCap,
      maxOfficers: row.maxOfficers,
      nameMinLength: row.nameMinLength,
      nameMaxLength: row.nameMaxLength,
      tagMinLength: row.tagMinLength,
      tagMaxLength: row.tagMaxLength,
      emblemIds: row.emblemIds,
      maxOpenJoinRequests:
        row.maxOpenJoinRequests ?? DEFAULT_CREW_CONFIG.maxOpenJoinRequests,
      maxInvitesPerCrewPerDay:
        row.maxInvitesPerCrewPerDay ??
        DEFAULT_CREW_CONFIG.maxInvitesPerCrewPerDay,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

function withLimitDefaults(view: CrewConfigView): CrewConfigView {
  return {
    ...view,
    maxOpenJoinRequests:
      view.maxOpenJoinRequests ?? DEFAULT_CREW_CONFIG.maxOpenJoinRequests,
    maxInvitesPerCrewPerDay:
      view.maxInvitesPerCrewPerDay ??
      DEFAULT_CREW_CONFIG.maxInvitesPerCrewPerDay,
  };
}
