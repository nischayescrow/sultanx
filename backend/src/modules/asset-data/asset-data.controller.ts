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
} from '@nestjs/common';
import { AssetDataService } from './asset-data.service';
import {
  CreateAssetDataDto,
  UpdateAssetDataDto,
} from './dto/create-asset-data.dto';

@Controller('admin/asset-data')
export class AssetDataController {
  constructor(private readonly assetDataService: AssetDataService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateAssetDataDto) {
    return this.assetDataService.create(dto);
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all: boolean,
  ) {
    return this.assetDataService.findAll(limit, page, all);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.assetDataService.findById(id);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text?.trim()) return this.assetDataService.findAll(limit, page, false);
    return this.assetDataService.search(text, limit, page);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  update(@Param('id') id: string, @Body() dto: UpdateAssetDataDto) {
    return this.assetDataService.updateById(id, dto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  delete(@Param('id') id: string) {
    return this.assetDataService.deleteById(id);
  }
}
