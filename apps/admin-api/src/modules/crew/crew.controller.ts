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
import { CrewService } from './crew.service';
import { CreateCrewDto, UpdateCrewDto } from './dto/crew.dto';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('social')
@Controller('admin/crew')
export class CrewController {
  constructor(private readonly crewService: CrewService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid crew id!');
    }
    return this.crewService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.trim().length < 1) {
      return this.crewService.findAll(limit, page);
    }
    return this.crewService.search(text, limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateCrewDto) {
    return this.crewService.create(dto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  update(@Param('id') id: string, @Body() dto: UpdateCrewDto) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid crew id!');
    }
    return this.crewService.update(id.trim(), dto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  delete(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid crew id!');
    }
    return this.crewService.deleteById(id.trim());
  }
}
