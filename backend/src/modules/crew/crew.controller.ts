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
import { CrewService } from './crew.service';
import { CreateCrewDto, UpdateCrewDto } from './dto/crew.dto';
import { RequirePermission } from '@/common/access/access.decorators';

/**
 * ADM crew pages. Create, delete and remove member go through DriftGame's
 * crew service with the staff member's own token (EV-025: the game sends
 * the crew event, source `admin`); the game allows Support and Admin, as
 * the `social` write here.
 */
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
  create(@Req() req: Request, @Body() dto: CreateCrewDto) {
    return this.crewService.create(dto, req.headers.authorization);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  update(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateCrewDto,
  ) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid crew id!');
    }
    return this.crewService.update(id.trim(), dto, req.headers.authorization);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  delete(@Req() req: Request, @Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid crew id!');
    }
    return this.crewService.deleteById(id.trim(), req.headers.authorization);
  }
}
