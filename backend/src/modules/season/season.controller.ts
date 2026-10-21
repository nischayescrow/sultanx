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
import { CreateSeasonDto, UpdateSeasonDto } from './dto/season.dto';
import { SeasonService } from './season.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('progression')
@Controller('admin/season')
export class SeasonController {
  constructor(private readonly seasonService: SeasonService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid season id!');
    }
    return this.seasonService.findById(id.trim());
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(@Query('limit') limit: number, @Query('page') page: number) {
    return this.seasonService.findAll(limit, page);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text?.trim()) {
      return this.seasonService.findAll(limit, page);
    }
    return this.seasonService.search(text, limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateSeasonDto) {
    return this.seasonService.create(dto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(@Param('id') id: string, @Body() dto: UpdateSeasonDto) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid season id!');
    }
    return this.seasonService.updateById(id.trim(), dto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid season id!');
    }
    return this.seasonService.deleteById(id.trim());
  }

  @Post('activate/:id')
  @HttpCode(HttpStatus.OK)
  activate(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid season id!');
    }
    return this.seasonService.activate(id.trim());
  }

  @Post('deactivate/:id')
  @HttpCode(HttpStatus.OK)
  deactivate(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid season id!');
    }
    return this.seasonService.deactivate(id.trim());
  }
}
