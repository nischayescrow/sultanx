import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { Language } from '@/types/common.type';
import { AssetDataService } from '../asset-data/asset-data.service';
import { GameDataService } from '../game-data/game-data.service';
import { AssetType } from '../asset-data/schemas/assetData.schema';
import { LocalizationService } from '../localization/localization.service';
import { LocalizedTextType } from '../localization/types/localized.type';
import { RedisService } from '../redis/redis.service';
import { CreateCarDto, UpdateCarDto } from './dto/create-car.dto';
import { CarRepository } from './repositories/car.repository';
import { Car, CarStatus } from './schemas/car.schema';
import {
  CarDoc,
  CarFindAllResType,
  CarFullDoc,
  CarPayload,
} from './types/car.type';
import { MongoEntity } from '../../types/common.type';

@Injectable()
export class CarService {
  constructor(
    private readonly carRepo: CarRepository,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: CarFullDoc }> {
    const carId = id.trim();
    let car: MongoEntity<Car> | null = null;
    const cached = await this.redisService.get(`car:${carId}`);

    if (cached) car = JSON.parse(cached) as MongoEntity<Car>;
    if (!car) {
      car = await this.carRepo.findById(carId);
      await this.redisService.set(`car:${carId}`, car);
    }

    return { data: this.toFullDocument(car) };
  }

  async findAll(limit = 10, page = 0, all = false): Promise<CarFindAllResType> {
    const cars = await this.carRepo.findAll(limit, page, all);
    return {
      data: cars.data.map((car) => this.toEnglishDocument(car)),
      total: cars.total,
      page,
      limit,
    };
  }

  async search(text: string, limit = 10, page = 0): Promise<CarFindAllResType> {
    const cars = await this.carRepo.search(text.trim(), limit, page);
    return {
      data: cars.data.map((car) => this.toEnglishDocument(car)),
      total: cars.total,
      page,
      limit,
    };
  }

  async existsByAssetId(assetId: number): Promise<boolean> {
    return Boolean(await this.carRepo.findByAssetId(assetId));
  }

  async create(dto: CreateCarDto) {
    const duplicate = await this.carRepo.findByAssetId(dto.assetId);
    if (duplicate) {
      throw new BadRequestException(
        'A car already exists with the given asset id!',
      );
    }

    const payload: CarPayload = {
      name: await this.localize(dto.name.trim()),
      topSpeed: dto.topSpeed,
      breaking: dto.breaking,
      fuel: dto.fuel,
      unlockedAtLevel: dto.unlockedAtLevel,
      assetId: dto.assetId,
      status: dto.status ?? CarStatus.ACTIVE,
    };

    await this.carRepo.create(payload);
    await this.invalidateListCaches();

    return { message: 'Car created successfully' };
  }

  async updateById(id: string, dto: UpdateCarDto) {
    const carId = id.trim();
    const current = await this.carRepo.findById(carId);

    const payload: Partial<CarPayload> = {
      topSpeed: dto.topSpeed,
      breaking: dto.breaking,
      fuel: dto.fuel,
      unlockedAtLevel: dto.unlockedAtLevel,
      assetId: dto.assetId,
      status: dto.status,
    };

    if (dto.name !== undefined) {
      payload.name = await this.localize(dto.name.trim());
    }

    const updated = await this.carRepo.update(carId, payload);
    await this.invalidateCaches(carId, current.assetId, updated.assetId);

    return { message: 'Car updated successfully' };
  }

  async deleteById(id: string) {
    const carId = id.trim();
    const current = await this.carRepo.findById(carId);

    const hasLinkedAsset = await this.assetDataService.existsByTypeAndId(
      AssetType.CAR_MODEL,
      current.assetId,
    );
    const hasLinkedGameData =
      await this.gameDataService.isLinkedByCarRefId(carId);

    if (hasLinkedAsset || hasLinkedGameData) {
      throw new BadRequestException(
        'Asset data is linked to this car. Delete the linked asset data first, then delete the car.',
      );
    }

    const deleted = await this.carRepo.deleteById(carId);
    if (!deleted) throwNotFoundException('Car not found!', carId);
    await this.invalidateCaches(carId, current.assetId);

    return { message: 'Car deleted successfully' };
  }

  private async localize(text: string): Promise<LocalizedTextType> {
    return {
      en: text,
      ar: await this.localService.translateText(text, Language.ARABIC),
    };
  }

  private toFullDocument(car: MongoEntity<Car>): CarFullDoc {
    return {
      id: String(car._id),
      name: car.name as LocalizedTextType,
      topSpeed: car.topSpeed,
      breaking: car.breaking,
      fuel: car.fuel,
      unlockedAtLevel: car.unlockedAtLevel,
      assetId: car.assetId,
      status: car.status as CarStatus,
      createdAt: car.createdAt,
      updatedAt: car.updatedAt,
    };
  }

  private toEnglishDocument(car: MongoEntity<Car>): CarDoc {
    return {
      ...this.toFullDocument(car),
      name: car.name.en,
    };
  }

  private async invalidateListCaches(): Promise<void> {
    await Promise.all([
      this.redisService.delPattern('car:all:*'),
      this.redisService.delPattern('gameData:*'),
    ]);
  }

  private async invalidateCaches(
    id: string,
    assetId?: number,
    nextAssetId?: number,
  ): Promise<void> {
    const tasks = [
      this.redisService.del(`car:${id}`),
      this.redisService.delPattern('car:all:*'),
      this.redisService.delPattern('gameData:*'),
    ];

    if (assetId !== undefined) {
      tasks.push(this.redisService.del(`car:assetId:${assetId}`));
    }
    if (nextAssetId !== undefined && nextAssetId !== assetId) {
      tasks.push(this.redisService.del(`car:assetId:${nextAssetId}`));
    }

    await Promise.all(tasks);
  }
}
