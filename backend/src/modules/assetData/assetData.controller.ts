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

@Controller('item')
export class AssetDataController {
  constructor(private readonly assetDataService: AssetDataService) {}
}
