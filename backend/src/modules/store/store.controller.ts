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

@Controller('store')
export class StoreController {
  constructor(private readonly storeService: StoreService) {}

  @Get('list')
  @HttpCode(HttpStatus.OK)
  findActiveWithAssets(@Req() req: FastifyRequest) {
    return this.storeService.findActiveWithAssets(req.user);
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit?: string, @Query('page') page?: string) {
    return this.storeService.findAll(
      limit ? Number(limit) : 10,
      page ? Number(page) : 0,
    );
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findByIdWithAssets(@Param('id') id: string, @Req() req: FastifyRequest) {
    return this.storeService.findByIdWithAssets(id.trim(), req.user);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createStoreDto: CreateStoreDto) {
    return this.storeService.create(createStoreDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(@Param('id') id: string, @Body() updateStoreDto: UpdateStoreDto) {
    return this.storeService.updateById(id.trim(), updateStoreDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.storeService.deleteById(id.trim());
  }
}
