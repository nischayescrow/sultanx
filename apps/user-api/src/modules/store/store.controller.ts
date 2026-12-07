import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  ParseEnumPipe,
  Query,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { StoreService } from './store.service';
import { AssetType } from '../assetData/schemas/assetData.schema';

@Controller('store')
export class StoreController {
  constructor(private readonly storeService: StoreService) {}

  /** Authenticated store catalog for the given asset type. */
  @Get('list')
  @HttpCode(HttpStatus.OK)
  findActiveWithAssets(
    @Req() req: FastifyRequest,
    @Query('assetType', new ParseEnumPipe(AssetType)) assetType: AssetType,
  ) {
    return this.storeService.findActiveWithAssets(req.user, assetType);
  }
}
