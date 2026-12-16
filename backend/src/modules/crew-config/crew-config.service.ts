import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { MongoEntity } from '@/types/common.type';
import { RedisService } from '../redis/redis.service';
import {
  CreateCrewConfigDto,
  UpdateCrewConfigDto,
} from './dto/crew-config.dto';
import { CrewConfigRepository } from './repositories/crew-config.repository';
import { CrewConfig, CrewConfigStatus } from './schemas/crew-config.schema';
import { CrewConfigView } from './types/crew-config.type';
import { DEFAULT_CREW_CONFIG } from './defaults/default-crew-config';

const ACTIVE_CACHE_KEY = 'crewConfig:active';

@Injectable()
export class CrewConfigService implements OnModuleInit {
  constructor(
    private readonly configRepo: CrewConfigRepository,
    private readonly redisService: RedisService,
  ) {}

  async onModuleInit() {
    try {
      const existing = await this.configRepo.findOne();
      if (!existing) {
        await this.configRepo.createDefault();
        await this.redisService.del(ACTIVE_CACHE_KEY);
      }
    } catch (error) {
      console.log('CrewConfig bootstrap failed:', error);
    }
  }

  async getActive(): Promise<CrewConfigView | null> {
    const cached = await this.redisService.get(ACTIVE_CACHE_KEY);
    if (cached) {
      return JSON.parse(cached) as CrewConfigView;
    }

    const doc = await this.configRepo.findActive();
    if (!doc) return null;

    const view = this.toView(doc);
    await this.redisService.set(ACTIVE_CACHE_KEY, view);
    return view;
  }

  async findAll(limit = 10, page = 0) {
    return this.search(undefined, limit, page);
  }

  async search(text: string | undefined, limit = 10, page = 0) {
    const safeLimit = Number(limit) > 0 ? Number(limit) : 10;
    const safePage = Number(page) >= 0 ? Number(page) : 0;
    const result = await this.configRepo.search(text, safeLimit, safePage);

    return {
      data: result.data.map((doc) => this.toView(doc)),
      total: result.total,
      page: safePage,
      limit: safeLimit,
    };
  }

  async findById(id: string) {
    const doc = await this.requireConfig(id);
    return { data: this.toView(doc) };
  }

  async create(dto: CreateCrewConfigDto) {
    const payload = this.normalize(dto);
    const created = await this.configRepo.create(payload);
    if (payload.status === CrewConfigStatus.ACTIVE) {
      await this.configRepo.deactivateOthers(String(created._id));
    }
    await this.redisService.del(ACTIVE_CACHE_KEY);
    return {
      message: 'Crew config created successfully',
      id: String(created._id),
    };
  }

  async update(id: string, dto: UpdateCrewConfigDto) {
    const current = await this.requireConfig(id);
    if (
      dto.status === undefined &&
      dto.maxMembers === undefined &&
      dto.memberSeasonRankXpCap === undefined &&
      dto.maxOfficers === undefined &&
      dto.nameMinLength === undefined &&
      dto.nameMaxLength === undefined &&
      dto.tagMinLength === undefined &&
      dto.tagMaxLength === undefined &&
      dto.emblemIds === undefined &&
      dto.maxOpenJoinRequests === undefined &&
      dto.maxInvitesPerCrewPerDay === undefined
    ) {
      throw new BadRequestException('No crew config fields to update');
    }

    if (dto.status === CrewConfigStatus.INACTIVE) {
      await this.assertNotOnlyActive(current);
    }

    const payload = this.normalize({
      status: dto.status ?? current.status,
      maxMembers: dto.maxMembers ?? current.maxMembers,
      memberSeasonRankXpCap:
        dto.memberSeasonRankXpCap ?? current.memberSeasonRankXpCap ?? 0,
      maxOfficers: dto.maxOfficers ?? current.maxOfficers,
      nameMinLength: dto.nameMinLength ?? current.nameMinLength,
      nameMaxLength: dto.nameMaxLength ?? current.nameMaxLength,
      tagMinLength: dto.tagMinLength ?? current.tagMinLength,
      tagMaxLength: dto.tagMaxLength ?? current.tagMaxLength,
      emblemIds: dto.emblemIds ?? current.emblemIds,
      maxOpenJoinRequests:
        dto.maxOpenJoinRequests ?? current.maxOpenJoinRequests,
      maxInvitesPerCrewPerDay:
        dto.maxInvitesPerCrewPerDay ?? current.maxInvitesPerCrewPerDay,
    });

    await this.configRepo.updateById(id, payload);
    if (payload.status === CrewConfigStatus.ACTIVE) {
      await this.configRepo.deactivateOthers(id);
    }
    await this.redisService.del(ACTIVE_CACHE_KEY);
    return { message: 'Crew config updated successfully' };
  }

  async deleteById(id: string) {
    const current = await this.requireConfig(id);
    await this.assertNotOnlyActive(current);
    await this.configRepo.deleteById(id);
    await this.redisService.del(ACTIVE_CACHE_KEY);
    return { message: 'Crew config deleted successfully' };
  }

  /**
   * BF68 item 13: the game reads the one active crew config. Deleting it, or
   * switching it off, would leave none: the game's CrewService.activeRules()
   * then throws 400 "Crew config is not available", so creating or joining a
   * crew fails. To replace it, make another one active: that switches this
   * one off. An inactive config can be deleted freely.
   */
  private async assertNotOnlyActive(
    current: MongoEntity<CrewConfig>,
  ): Promise<void> {
    if (current.status !== CrewConfigStatus.ACTIVE) return;
    if ((await this.configRepo.countActive()) > 1) return;
    throw new ConflictException(
      'This is the only active crew settings. Make another one active first (that switches this one off); then this one can be switched off or deleted.',
    );
  }

  private async requireConfig(id: string): Promise<MongoEntity<CrewConfig>> {
    const doc = await this.configRepo.findById(id);
    if (!doc) {
      throw new NotFoundException('Crew config not found');
    }
    return doc;
  }

  private normalize(dto: CreateCrewConfigDto): CreateCrewConfigDto & {
    memberSeasonRankXpCap: number;
    maxOpenJoinRequests: number;
    maxInvitesPerCrewPerDay: number;
  } {
    if (dto.nameMinLength > dto.nameMaxLength) {
      throw new BadRequestException(
        'Name min length cannot be greater than name max length',
      );
    }
    if (dto.tagMinLength > dto.tagMaxLength) {
      throw new BadRequestException(
        'Tag min length cannot be greater than tag max length',
      );
    }
    if (dto.maxOfficers >= dto.maxMembers) {
      throw new BadRequestException(
        'Max officers must be less than max members',
      );
    }

    const emblemIds = [...new Set(dto.emblemIds)];
    return {
      ...dto,
      memberSeasonRankXpCap: dto.memberSeasonRankXpCap ?? 0,
      maxOpenJoinRequests:
        dto.maxOpenJoinRequests ?? DEFAULT_CREW_CONFIG.maxOpenJoinRequests,
      maxInvitesPerCrewPerDay:
        dto.maxInvitesPerCrewPerDay ??
        DEFAULT_CREW_CONFIG.maxInvitesPerCrewPerDay,
      emblemIds,
    };
  }

  private toView(doc: MongoEntity<CrewConfig>): CrewConfigView {
    return {
      id: String(doc._id),
      status: doc.status,
      maxMembers: doc.maxMembers,
      memberSeasonRankXpCap: doc.memberSeasonRankXpCap ?? 0,
      maxOfficers: doc.maxOfficers,
      nameMinLength: doc.nameMinLength,
      nameMaxLength: doc.nameMaxLength,
      tagMinLength: doc.tagMinLength,
      tagMaxLength: doc.tagMaxLength,
      emblemIds: doc.emblemIds,
      maxOpenJoinRequests:
        doc.maxOpenJoinRequests ?? DEFAULT_CREW_CONFIG.maxOpenJoinRequests,
      maxInvitesPerCrewPerDay:
        doc.maxInvitesPerCrewPerDay ??
        DEFAULT_CREW_CONFIG.maxInvitesPerCrewPerDay,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }
}
