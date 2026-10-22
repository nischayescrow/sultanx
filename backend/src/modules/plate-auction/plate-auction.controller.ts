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
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreatePlateAuctionDto,
  UpdatePlateAuctionDto,
} from './dto/plate-auction.dto';
import { PlateAuctionService } from './plate-auction.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('store')
@Controller('admin/plate-auction')
export class PlateAuctionController {
  constructor(private readonly plateAuctionService: PlateAuctionService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid auction id!');
    }
    return this.plateAuctionService.findById(id.trim());
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit: number, @Query('page') page: number) {
    return this.plateAuctionService.findAll(limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreatePlateAuctionDto) {
    return this.plateAuctionService.create(dto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(@Param('id') id: string, @Body() dto: UpdatePlateAuctionDto) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid auction id!');
    }
    return this.plateAuctionService.updateById(id.trim(), dto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid auction id!');
    }
    return this.plateAuctionService.deleteById(id.trim());
  }

  @Post('open/:id')
  @HttpCode(HttpStatus.OK)
  open(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid auction id!');
    }
    return this.plateAuctionService.open(id.trim());
  }

  @Post('close/:id')
  @HttpCode(HttpStatus.OK)
  close(@Req() req: Request, @Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid auction id!');
    }
    return this.plateAuctionService.close(id.trim(), req.headers.authorization);
  }

  @Post('cancel/:id')
  @HttpCode(HttpStatus.OK)
  cancel(@Req() req: Request, @Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid auction id!');
    }
    return this.plateAuctionService.cancel(
      id.trim(),
      req.headers.authorization,
    );
  }
}
