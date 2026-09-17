import { Controller, Get, Param, HttpCode, HttpStatus } from '@nestjs/common';
import { AssetDataService } from './assetData.service';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('asset-data')
export class AssetDataController {
  constructor(private readonly assetDataService: AssetDataService) {}
}
