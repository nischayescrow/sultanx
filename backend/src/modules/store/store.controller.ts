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

  @Get('list')
  @HttpCode(HttpStatus.OK)
  findActiveWithAssets(
    @Req() req: FastifyRequest,
    @Query('assetType') assetType: AssetType,
  ) {
    return this.storeService.findActiveWithAssets(req.user, assetType);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createStoreDto: CreateStoreDto) {
    return this.storeService.create(createStoreDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updateStoreDto: UpdateStoreDto,
  ) {
    return this.storeService.updateById(id, updateStoreDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.storeService.deleteById(id);
  }
}
