import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { StoreService } from './store.service';
import { CreateStoreDto, UpdateStoreDto } from './dto/store.dto';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('store')
export class StoreController {
  constructor(private readonly storeService: StoreService) {}

  /** Authenticated store catalog for the given asset type. */
  @Get('list')
  @HttpCode(HttpStatus.OK)
  findActiveWithAssets(
    @Req() req: FastifyRequest,
    @Query('assetType') assetType: AssetType,
  ) {
    return this.storeService.findActiveWithAssets(req.user, assetType);
  }
}
