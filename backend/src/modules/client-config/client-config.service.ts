import { BadRequestException, Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { Language } from '@/types/common.type';
import { LocalizationService } from '../localization/localization.service';
import { LocalizedTextType } from '../localization/types/localized.type';
import { RedisService } from '../redis/redis.service';
import { ClientConfigBroadcastPayload } from '../redis/types/redis.type';
import { MongoEntity } from '../../types/common.type';
import { CreateClientConfigDto } from './dto/create-config.dto';
import { UpdateClientConfigDto } from './dto/update-config.dto';
import { ClientConfigRepository } from './repositories/client-config.repository';
import { ClientConfig } from './schemas/client-config.schema';
import {
  ClientConfigDoc,
  ClientConfigFindAllResType,
  ClientConfigFullDoc,
  ClientConfigPayload,
  UnderMaintenancePayload,
} from './types/client-config.type';

@Injectable()
export class ClientConfigService {
  constructor(
    private readonly clientConfigRepo: ClientConfigRepository,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: ClientConfigFullDoc }> {
    const configId = id.trim();
    let config: MongoEntity<ClientConfig> | null = null;
    const cached = await this.redisService.get(
      `masterClientConfig:id:${configId}`,
    );

    if (cached) config = JSON.parse(cached) as MongoEntity<ClientConfig>;
    if (!config) {
      config = await this.clientConfigRepo.findById(configId);
      await this.redisService.set(`masterClientConfig:id:${configId}`, config);
    }

    return { data: this.toFullDocument(config) };
  }

  async findByVersion(version: number): Promise<{ data: ClientConfigFullDoc }> {
    let config: MongoEntity<ClientConfig> | null = null;
    const cached = await this.redisService.get(`masterClientConfig:${version}`);

    if (cached) config = JSON.parse(cached) as MongoEntity<ClientConfig>;
    if (!config) {
      config = await this.clientConfigRepo.findByBuildVer(version);
      if (!config) {
        throwNotFoundException('Client config not found!', version);
      }
      await this.redisService.set(`masterClientConfig:${version}`, config);
    }

    return { data: this.toFullDocument(config) };
  }

  async findAll(limit = 10, page = 0): Promise<ClientConfigFindAllResType> {
    const configs = await this.clientConfigRepo.findAll(limit, page);
    return {
      data: configs.data.map((config) => this.toEnglishDocument(config)),
      total: configs.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<ClientConfigFindAllResType> {
    const configs = await this.clientConfigRepo.search(
      text.trim(),
      limit,
      page,
    );
    return {
      data: configs.data.map((config) => this.toEnglishDocument(config)),
      total: configs.total,
      page,
      limit,
    };
  }

  async create(dto: CreateClientConfigDto) {
    const duplicate = await this.clientConfigRepo.findByBuildVer(
      dto.clientBuildVersion,
    );
    if (duplicate) {
      throw new BadRequestException(
        'Config with that build version already exist!',
      );
    }

    const payload: ClientConfigPayload = {
      clientBuildVersion: dto.clientBuildVersion,
      updateRequired: dto.updateRequired,
      underMaintenance: {
        currentStatus: dto.underMaintenance.currentStatus,
        upcomingStatus: dto.underMaintenance.upcomingStatus,
        message: await this.localize(dto.underMaintenance.message),
      },
    };

    const created = await this.clientConfigRepo.create(payload);
    const createdId = String(created._id);

    await this.invalidateCaches(createdId, created.clientBuildVersion);

    if (this.shouldBroadcastConfig(created)) {
      await this.triggerMaintenance(
        created.clientBuildVersion,
        this.toBroadcastPayload(created),
      );
    }

    return { message: 'Config created successfully' };
  }

  async updateById(id: string, dto: UpdateClientConfigDto) {
    const configId = id.trim();
    const current = await this.clientConfigRepo.findById(configId);
    const oldVersion = current.clientBuildVersion;
    const oldUpdateRequired = Boolean(current.updateRequired);
    const oldMaintenanceStatus = current.underMaintenance.currentStatus;
    const oldMessage = (current.underMaintenance.message as LocalizedTextType).en;

    if (dto.clientBuildVersion !== undefined) {
      const duplicate = await this.clientConfigRepo.findByBuildVer(
        dto.clientBuildVersion,
      );

      if (duplicate && String(duplicate._id) !== configId) {
        throw new BadRequestException(
          'Client config with same model already exist!',
        );
      }
    }

    const payload: Partial<ClientConfigPayload> = {
      clientBuildVersion: dto.clientBuildVersion,
      updateRequired: dto.updateRequired,
    };

    if (dto.underMaintenance !== undefined) {
      const { message, ...rest } = dto.underMaintenance;
      
      const underMaintenance: UnderMaintenancePayload = {
        currentStatus:
          rest.currentStatus ?? current.underMaintenance.currentStatus,
        upcomingStatus:
          rest.upcomingStatus ?? current.underMaintenance.upcomingStatus,
        message: current.underMaintenance.message as LocalizedTextType,
      };

      if (message !== undefined) {
        underMaintenance.message = await this.localize(message);
      }

      payload.underMaintenance = underMaintenance;
    }

    const updated = await this.clientConfigRepo.update(configId, payload);

    await this.invalidateCaches(configId, oldVersion);
    if (updated.clientBuildVersion !== oldVersion) {
      await this.invalidateCaches(configId, updated.clientBuildVersion);
    }

    const newMessage = (updated.underMaintenance.message as LocalizedTextType).en;
    const updateRequiredChanged =
      Boolean(updated.updateRequired) !== oldUpdateRequired;
    const maintenanceChanged =
      updated.underMaintenance.currentStatus !== oldMaintenanceStatus;
    const messageChanged = newMessage !== oldMessage;
    const hasActiveBroadcastState =
      Boolean(updated.updateRequired) ||
      updated.underMaintenance.currentStatus;

    const configChanged =
      updateRequiredChanged ||
      maintenanceChanged ||
      (messageChanged && hasActiveBroadcastState);

    if (configChanged) {
      await this.triggerMaintenance(
        updated.clientBuildVersion,
        this.toBroadcastPayload(updated),
      );
    }

    return { message: 'Config updated successfully' };
  }

  async deleteById(id: string) {
    const configId = id.trim();
    const current = await this.clientConfigRepo.findById(configId);

    if (this.shouldBroadcastConfig(current)) {
      await this.triggerMaintenance(current.clientBuildVersion, {
        updateRequired: false,
        underMaintenance: false,
        message: '',
      });
    }

    await this.clientConfigRepo.deleteById(configId);
    await this.invalidateCaches(configId, current.clientBuildVersion);

    return { message: 'Config deleted successfully' };
  }

  private async localize(text: string): Promise<LocalizedTextType> {
    return {
      en: text,
      ar: await this.localService.translateText(text, Language.ARABIC),
    };
  }

  private toFullDocument(
    config: MongoEntity<ClientConfig>,
  ): ClientConfigFullDoc {
    return {
      id: String(config._id),
      clientBuildVersion: config.clientBuildVersion,
      // Legacy docs may still store 0/1 from the old UpdateRequired enum
      updateRequired: Boolean(config.updateRequired),
      underMaintenance: {
        currentStatus: config.underMaintenance.currentStatus,
        upcomingStatus: config.underMaintenance.upcomingStatus,
        message: config.underMaintenance.message as LocalizedTextType,
      },
      createdAt: config.createdAt!,
      updatedAt: config.updatedAt!,
    };
  }

  private toEnglishDocument(
    config: MongoEntity<ClientConfig>,
  ): ClientConfigDoc {
    const full = this.toFullDocument(config);
    return {
      ...full,
      underMaintenance: {
        currentStatus: full.underMaintenance.currentStatus,
        upcomingStatus: full.underMaintenance.upcomingStatus,
        message: full.underMaintenance.message.en,
      },
    };
  }

  private async invalidateCaches(id: string, version: number): Promise<void> {
    await Promise.all([
      this.redisService.del(`masterClientConfig:${version}`),
      this.redisService.del(`masterClientConfig:id:${id}`),
      this.redisService.del(`masterClientConfig:version:${version}`),
    ]);
  }

  private shouldBroadcastConfig(config: MongoEntity<ClientConfig>): boolean {
    return (
      Boolean(config.updateRequired) ||
      config.underMaintenance.currentStatus
    );
  }

  private toBroadcastPayload(
    config: MongoEntity<ClientConfig>,
  ): ClientConfigBroadcastPayload {
    const message = config.underMaintenance.message as LocalizedTextType;

    return {
      updateRequired: Boolean(config.updateRequired),
      underMaintenance: config.underMaintenance.currentStatus,
      message: message.en,
    };
  }

  private async triggerMaintenance(
    clientBuildVersion: number,
    payload: ClientConfigBroadcastPayload,
  ): Promise<void> {
    if (payload.underMaintenance) {
      await this.redisService.sadd(
        `undermaintainance:list`,
        String(clientBuildVersion),
      );
    } else {
      await this.redisService.srem(
        `undermaintainance:list`,
        String(clientBuildVersion),
      );
    }

    if (payload.updateRequired || payload.underMaintenance) {
      await this.redisService.hset(
        `undermaintainance:version:${clientBuildVersion}`,
        { ...payload, clientBuildVersion },
      );
    } else {
      await this.redisService.del(
        `undermaintainance:version:${clientBuildVersion}`,
      );
    }

    this.redisService.publish(
      'under-maintenance:changed',
      JSON.stringify(payload),
    );
  }
}
