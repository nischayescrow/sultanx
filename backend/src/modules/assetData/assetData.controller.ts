import {
  Controller,
  Get,
  Param,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { AssetDataService } from './assetData.service';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('asset-data')
export class AssetDataController {
  constructor(private readonly assetDataService: AssetDataService) {}

  /** Localized AssetData for a Mongo catalog id. */
  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.assetDataService.findById(id);
  }

  /** Full multilingual AssetData document (admin/internal). */
  @Get('full-doc/:id')
  @HttpCode(HttpStatus.OK)
  fullDoc(@Param('id', ParseMongoIdPipe) id: string) {
    return this.assetDataService.findByIdFullDoc(id);
  }
}
