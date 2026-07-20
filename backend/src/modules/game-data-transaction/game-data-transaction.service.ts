import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Language, MongoEntity } from '@/types/common.type';
import { LocalizationService } from '../localization/localization.service';
import { LocalizedTextType } from '../localization/types/localized.type';
import { RedisService } from '../redis/redis.service';
import { User } from '../user/schemas/user.schema';
import {
  AssetType,
  CurrencyType,
} from '../asset-data/schemas/assetData.schema';
import {
  CreateGameDataTrxnDto,
  UpdateGameDataTrxnDto,
} from './dto/create-game-data-transaction.dto';
import { GameDataTrxnRepository } from './repositories/game-data-transaction.repository';
import {
  GameDataTrxn,
  GameDataTrxnType,
} from './schemas/game-data-transaction.schema';
import {
  GameDataTrxnDoc,
  GameDataTrxnFindAllResType,
  GameDataTrxnFindByUserIdResType,
  GameDataTrxnFullDoc,
  GameDataTrxnPayload,
} from './types/game-data-transaction.type';

@Injectable()
export class GameDataTrxnService {
  constructor(
    private readonly gameDataTrxnRepo: GameDataTrxnRepository,
    @InjectModel(User.name)
    private readonly userModel: Model<User>,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: GameDataTrxnFullDoc }> {
    const transactionId = id.trim();
    let transaction: MongoEntity<GameDataTrxn> | null = null;
    const cached = await this.redisService.get(`gameDataTrxn:${transactionId}`);

    if (cached) {
      transaction = JSON.parse(cached) as MongoEntity<GameDataTrxn>;
    }

    if (!transaction) {
      transaction = await this.gameDataTrxnRepo.findById(transactionId);
      await this.redisService.set(`gameDataTrxn:${transactionId}`, transaction);
    }

    return { data: this.toFullDocument(transaction) };
  }

  async findByUserId(userId: string): Promise<GameDataTrxnFindByUserIdResType> {
    const transactions = await this.gameDataTrxnRepo.findByUserId(
      userId.trim(),
    );

    return {
      data: transactions.map((transaction) =>
        this.toEnglishDocument(transaction),
      ),
    };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<GameDataTrxnFindAllResType> {
    const transactions = await this.gameDataTrxnRepo.findAll(limit, page, all);

    return {
      data: transactions.data.map((transaction) =>
        this.toEnglishDocument(transaction),
      ),
      total: transactions.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<GameDataTrxnFindAllResType> {
    const transactions = await this.gameDataTrxnRepo.search(
      text.trim(),
      limit,
      page,
    );

    return {
      data: transactions.data.map((transaction) =>
        this.toEnglishDocument(transaction),
      ),
      total: transactions.total,
      page,
      limit,
    };
  }

  async create(dto: CreateGameDataTrxnDto) {
    const normalizedUserId = dto.userId.trim();
    await this.assertUserExists(normalizedUserId);
    this.validateCurrency(dto.assetType, dto.currencyType);

    const assetName = dto.assetName.trim();
    const assetDescription = dto.assetDescription?.trim();

    const payload: GameDataTrxnPayload = {
      userId: new Types.ObjectId(normalizedUserId),
      source: dto.source,
      assetName: await this.localize(assetName),
      assetType: dto.assetType,
      assetId: dto.assetId,
      assetDescription: assetDescription
        ? await this.localize(assetDescription)
        : null,
      rarity: dto.rarity,
      quantity: dto.quantity,
      transactionType: dto.transactionType ?? GameDataTrxnType.CREDIT,
      isConsumable: dto.isConsumable ?? false,
      isTradable: dto.isTradable ?? false,
      expiresAt: dto.expiresAt ?? null,
    };

    if (dto.currencyType !== undefined) {
      payload.currencyType = dto.currencyType;
    }

    await this.gameDataTrxnRepo.create(payload);
    await this.invalidateUserCaches(normalizedUserId);

    return { message: 'Game data transaction created successfully' };
  }

  async updateById(id: string, dto: UpdateGameDataTrxnDto) {
    const transactionId = id.trim();
    const current = await this.gameDataTrxnRepo.findById(transactionId);
    const assetType = dto.assetType ?? current.assetType;
    const currencyType =
      dto.currencyType !== undefined ? dto.currencyType : current.currencyType;

    this.validateCurrency(assetType, currencyType);

    if (dto.userId !== undefined) {
      await this.assertUserExists(dto.userId);
    }

    const payload: Partial<GameDataTrxnPayload> = {
      source: dto.source,
      assetType: dto.assetType,
      assetId: dto.assetId,
      rarity: dto.rarity,
      quantity: dto.quantity,
      transactionType: dto.transactionType,
      isConsumable: dto.isConsumable,
      isTradable: dto.isTradable,
      expiresAt: dto.expiresAt,
    };

    if (dto.userId !== undefined) {
      payload.userId = new Types.ObjectId(dto.userId.trim());
    }

    if (dto.assetName !== undefined) {
      payload.assetName = await this.localize(dto.assetName.trim());
    }

    if (dto.assetDescription !== undefined) {
      const assetDescription = dto.assetDescription.trim();
      payload.assetDescription = assetDescription
        ? await this.localize(assetDescription)
        : null;
    }

    if (
      dto.assetType === AssetType.CURRENCY ||
      dto.currencyType !== undefined
    ) {
      payload.currencyType = currencyType;
    } else if (dto.assetType !== undefined) {
      payload.currencyType = undefined;
    }

    const updated = await this.gameDataTrxnRepo.update(transactionId, payload);
    await this.invalidateCaches(transactionId, String(updated.userId));

    return { message: 'Game data transaction updated successfully' };
  }

  async deleteById(id: string) {
    const transactionId = id.trim();
    const current = await this.gameDataTrxnRepo.findById(transactionId, {
      userId: 1,
    });
    await this.gameDataTrxnRepo.deleteById(transactionId);
    await this.invalidateCaches(transactionId, String(current.userId));

    return { message: 'Game data transaction deleted successfully' };
  }

  async deleteByUserId(userId: string) {
    const normalizedUserId = userId.trim();
    await this.assertUserExists(normalizedUserId);

    const transactions = await this.gameDataTrxnRepo.findByUserId(
      normalizedUserId,
      { _id: 1 },
    );
    await this.gameDataTrxnRepo.deleteByUserId(normalizedUserId);

    await Promise.all([
      ...transactions.map((transaction) =>
        this.redisService.del(`gameDataTrxn:${String(transaction._id)}`),
      ),
      this.invalidateUserCaches(normalizedUserId),
    ]);

    return { message: 'Game data transactions deleted successfully' };
  }

  private toFullDocument(
    transaction: MongoEntity<GameDataTrxn>,
  ): GameDataTrxnFullDoc {
    return {
      id: String(transaction._id),
      userId: String(transaction.userId),
      source: transaction.source,
      assetName: transaction.assetName as LocalizedTextType,
      assetType: transaction.assetType,
      currencyType: transaction.currencyType,
      assetId: transaction.assetId,
      assetDescription:
        transaction.assetDescription as LocalizedTextType | null,
      rarity: transaction.rarity,
      quantity: transaction.quantity,
      transactionType: transaction.transactionType,
      isConsumable: transaction.isConsumable,
      isTradable: transaction.isTradable,
      expiresAt: transaction.expiresAt,
      createdAt: transaction.createdAt,
      updatedAt: transaction.updatedAt,
    };
  }

  private toEnglishDocument(
    transaction: MongoEntity<GameDataTrxn>,
  ): GameDataTrxnDoc {
    return {
      ...this.toFullDocument(transaction),
      assetName: transaction.assetName.en,
      assetDescription: transaction.assetDescription?.en ?? null,
    };
  }

  private validateCurrency(
    assetType: AssetType,
    currencyType?: CurrencyType,
  ): void {
    if (assetType === AssetType.CURRENCY && currencyType === undefined) {
      throw new BadRequestException(
        'Currency type is required for currency assets!',
      );
    }

    if (assetType !== AssetType.CURRENCY && currencyType !== undefined) {
      throw new BadRequestException(
        'Currency type is only allowed for currency assets!',
      );
    }
  }

  private async localize(text: string): Promise<LocalizedTextType> {
    return {
      en: text,
      ar: await this.localService.translateText(text, Language.ARABIC),
    };
  }

  private async assertUserExists(userId: string): Promise<void> {
    const exists = await this.userModel.exists({ _id: userId.trim() });

    if (!exists) {
      throwNotFoundException('User not found!', userId);
    }
  }

  private async invalidateCaches(
    transactionId: string,
    userId: string,
  ): Promise<void> {
    await Promise.all([
      this.redisService.del(`gameDataTrxn:${transactionId}`),
      this.invalidateUserCaches(userId),
    ]);
  }

  private async invalidateUserCaches(userId: string): Promise<void> {
    await Promise.all([
      this.redisService.del(`playerInventoryData:user:mongo:${userId}`),
      this.redisService.delPattern(`playerInventoryData:user:full:${userId}:*`),
      this.redisService.delPattern(`playerInventoryData:user:${userId}:*`),
    ]);
  }
}
