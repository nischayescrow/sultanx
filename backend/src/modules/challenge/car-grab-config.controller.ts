import {
  BadRequestException,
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
import { isObjectIdOrHexString } from 'mongoose';
import { CarGrabConfigService } from './car-grab-config.service';
import {
  CreateCarGrabConfigDto,
  UpdateCarGrabConfigDto,
} from './dto/car-grab-config.dto';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('liveops')
@Controller('admin/car-grab-config')
export class CarGrabConfigController {
  constructor(private readonly carGrabConfigService: CarGrabConfigService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateCarGrabConfigDto) {
    return this.carGrabConfigService.create(dto);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.carGrabConfigService.findAll(limit, page);
    }
    return this.carGrabConfigService.search(text, limit, page);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid car grab config id!');
    }
    return this.carGrabConfigService.findById(id.trim());
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() dto: UpdateCarGrabConfigDto,
  ) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid car grab config id!');
    }
    return this.carGrabConfigService.updateById(id.trim(), dto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid car grab config id!');
    }
    return this.carGrabConfigService.deleteById(id.trim());
  }
}
