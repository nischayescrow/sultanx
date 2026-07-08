import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { AssetDataService } from './assetData.service';

@Controller('asset-data')
export class AssetDataController {
  constructor(private readonly assetDataService: AssetDataService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.assetDataService.findById(id.trim());
  }

  @Get('full-doc/:id')
  @HttpCode(HttpStatus.OK)
  fullDoc(@Param('id') id: string) {
    return this.assetDataService.findByIdFullDoc(id.trim());
  }
}
