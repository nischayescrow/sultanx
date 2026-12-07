import { BadRequestException, Injectable } from '@nestjs/common';
import { removeUndefined } from '@/utils/helperFunctions';
import { MongoEntity } from '@/types/common.type';
import { RedisService } from '../redis/redis.service';
import {
  CreateRankConfigDto,
  UpdateRankConfigDto,
} from './dto/rank-config.dto';
import { RANK_CONFIG_ALL_PATTERN } from './rank-config.cache';
import { RankConfigRepository } from './repositories/rank-config.repository';
import { RankConfig, RankConfigStatus } from './schemas/rank-config.schema';
import {
  RankConfigDoc,
  RankConfigFindAllResType,
} from './types/rank-config.type';

@Injectable()
export class RankConfigService {
  constructor(
    private readonly rankConfigRepo: RankConfigRepository,
    private readonly redisService: RedisService,
  ) {}

  private async invalidateCaches() {
    await this.redisService.delPattern(RANK_CONFIG_ALL_PATTERN);
  }

  private toDocument(doc: MongoEntity<RankConfig>): RankConfigDoc {
    return {
      id: String(doc._id),
      version: doc.version,
      status: doc.status,
      ladder: doc.ladder,
      demotion: doc.demotion,
      decay: doc.decay,
      driftDuel: doc.driftDuel,
      elimination: doc.elimination,
      inputCaps: doc.inputCaps,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  private async ensureSingleActive(exceptId?: string) {
    await this.rankConfigRepo.deactivateOthers(exceptId);
  }

  private async assertActiveConfigRemains(configId: string): Promise<void> {
    const active = await this.rankConfigRepo.findActive();
    if (!active || String(active._id) !== configId) {
      return;
    }

    throw new BadRequestException(
      'There must be one active rank config. Activate another config before deleting or deactivating this one.',
    );
  }

  private async assertVersionAvailable(
    version: number,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.rankConfigRepo.findByVersion(version);
    if (existing && String(existing._id) !== excludeId) {
      throw new BadRequestException(
        `Rank config version ${version} already exists!`,
      );
    }
  }

  private async assertCanCreate(status: RankConfigStatus): Promise<void> {
    const active = await this.rankConfigRepo.findActive();
    if (!active && status === RankConfigStatus.INACTIVE) {
      throw new BadRequestException(
        'There is no active rank config. Create this config as active, or activate an existing config first.',
      );
    }
  }

  async findById(id: string): Promise<{ data: RankConfigDoc }> {
    const config = await this.rankConfigRepo.findById(id.trim());
    return { data: this.toDocument(config) };
  }

  async findAll(limit = 10, page = 0): Promise<RankConfigFindAllResType> {
    const result = await this.rankConfigRepo.findAll(limit, page);
    return {
      data: result.data.map((doc) => this.toDocument(doc)),
      total: result.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<RankConfigFindAllResType> {
    const result = await this.rankConfigRepo.search(text.trim(), limit, page);
    return {
      data: result.data.map((doc) => this.toDocument(doc)),
      total: result.total,
      page,
      limit,
    };
  }

  async getActive(): Promise<{ data: RankConfigDoc }> {
    const doc = await this.rankConfigRepo.findActive();
    if (!doc) {
      throw new BadRequestException('No active rank config found.');
    }
    return { data: this.toDocument(doc) };
  }

  async create(createDto: CreateRankConfigDto) {
    const status = createDto.status ?? RankConfigStatus.INACTIVE;
    await this.assertCanCreate(status);
    if (status === RankConfigStatus.ACTIVE) {
      await this.ensureSingleActive();
    }

    const version =
      createDto.version ?? (await this.rankConfigRepo.findMaxVersion()) + 1;
    await this.assertVersionAvailable(version);

    const created = await this.rankConfigRepo.create({
      ...createDto,
      status,
      version,
    });

    await this.invalidateCaches();

    return {
      message: 'Rank config created successfully',
      id: String(created._id),
    };
  }

  async updateById(id: string, updateDto: UpdateRankConfigDto) {
    const configId = id.trim();
    const payload = removeUndefined<UpdateRankConfigDto>(updateDto);
    const current = await this.rankConfigRepo.findById(configId);
    const nextStatus = payload.status ?? current.status;

    if (payload.version !== undefined && payload.version !== current.version) {
      await this.assertVersionAvailable(payload.version, configId);
    }

    if (
      current.status === RankConfigStatus.ACTIVE &&
      nextStatus === RankConfigStatus.INACTIVE
    ) {
      await this.assertActiveConfigRemains(configId);
    }

    if (nextStatus === RankConfigStatus.ACTIVE) {
      await this.ensureSingleActive(configId);
    }

    await this.rankConfigRepo.update(
      configId,
      mergeNested(current as unknown as Record<string, unknown>, payload),
    );
    await this.invalidateCaches();

    return { message: 'Rank config updated successfully' };
  }

  async getDeleteStatus(id: string) {
    const config = await this.rankConfigRepo.findById(id.trim());
    const isActive = config.status === RankConfigStatus.ACTIVE;

    return {
      canDelete: !isActive,
      version: config.version,
      status: config.status,
    };
  }

  async deleteById(id: string) {
    const configId = id.trim();
    await this.assertActiveConfigRemains(configId);
    await this.rankConfigRepo.deleteById(configId);
    await this.invalidateCaches();

    return { message: 'Rank config deleted successfully' };
  }
}

/**
 * Nested objects (driftDuel, elimination, …) are replaced whole by $set, which
 * would drop fields DriftGame added that this form does not send. Merge each
 * sent object over the stored one instead.
 */
function mergeNested<T extends object>(
  current: Record<string, unknown>,
  payload: T,
): T {
  const merged: Record<string, unknown> = { ...(payload as object) };
  for (const [key, value] of Object.entries(payload)) {
    const stored = current[key];
    if (isPlainObject(value) && isPlainObject(stored)) {
      merged[key] = { ...stored, ...value };
    }
  }
  return merged as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
