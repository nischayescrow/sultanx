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
import {
  CreateRankConfigDto,
  UpdateRankConfigDto,
} from './dto/rank-config.dto';
import { RankConfigService } from './rank-config.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('design')
@Controller('admin/rank-config')
export class RankConfigController {
  constructor(private readonly rankConfigService: RankConfigService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid rank config id!');
    }
    return this.rankConfigService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.rankConfigService.findAll(limit, page);
    }
    return this.rankConfigService.search(text, limit, page);
  }

  @Get('active')
  @HttpCode(HttpStatus.OK)
  getActive() {
    return this.rankConfigService.getActive();
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createDto: CreateRankConfigDto) {
    return this.rankConfigService.create(createDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateDto: UpdateRankConfigDto,
  ) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid rank config id!');
    }
    return this.rankConfigService.updateById(id.trim(), updateDto);
  }

  @Get('delete-check/:id')
  @HttpCode(HttpStatus.OK)
  getDeleteStatus(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid rank config id!');
    }
    return this.rankConfigService.getDeleteStatus(id.trim());
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid rank config id!');
    }
    return this.rankConfigService.deleteById(id.trim());
  }
}
