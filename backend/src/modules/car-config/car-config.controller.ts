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
  Req,
} from '@nestjs/common';
import { CarConfigService } from './car-config.service';
import {
  CreateCarConfigDto,
  UpdateCarConfigDto,
} from './dto/create-car-config.dto';
import type { Request } from 'express';

@Controller('car-config')
export class CarConfigController {
  constructor(private readonly carConfigService: CarConfigService) {}

  @Patch('update/:carAssetId')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Req() req: Request,
    @Param('carAssetId') carAssetId: number,
    @Body() updateCarConfigDto: UpdateCarConfigDto,
  ) {
    return this.carConfigService.updateByCarAssetId(
      req.user,
      carAssetId,
      updateCarConfigDto,
    );
  }
}
