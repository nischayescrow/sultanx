import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Req,
} from '@nestjs/common';
import { CarConfigService } from './car-config.service';
import type { Request } from 'express';
import { UpdateUserCarConfigDto } from './dto/create-car-config.dto';

@Controller('car-config')
export class CarConfigController {
  constructor(private readonly carConfigService: CarConfigService) {}

  @Patch('update/car/:carAssetId')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Req() req: Request,
    @Param('carAssetId') carAssetId: number,
    @Body() updateCarConfigDto: UpdateUserCarConfigDto,
  ) {
    return this.carConfigService.updateByCarAssetId(
      req.user,
      carAssetId,
      updateCarConfigDto,
    );
  }
}
