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
import { CrewConfigService } from './crew-config.service';
import {
  CreateCrewConfigDto,
  UpdateCrewConfigDto,
} from './dto/crew-config.dto';
import { RequirePermission } from '@/common/access/access.decorators';

/**
 * Crew Config is game config, not crew moderation: its own area, so SUPPORT
 * (which keeps `social` write for Crews) gets 403 here. ADMIN, DESIGN and
 * LIVE_OPS read and write; GET needs read, POST / PATCH / DELETE need write.
 */
@RequirePermission('crewConfig')
@Controller('admin/crew-config')
export class CrewConfigController {
  constructor(private readonly crewConfigService: CrewConfigService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid crew config id!');
    }
    return this.crewConfigService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.trim().length < 1) {
      return this.crewConfigService.findAll(limit, page);
    }
    return this.crewConfigService.search(text, limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() dto: CreateCrewConfigDto) {
    return this.crewConfigService.create(dto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  update(@Param('id') id: string, @Body() dto: UpdateCrewConfigDto) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid crew config id!');
    }
    return this.crewConfigService.update(id.trim(), dto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  delete(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid crew config id!');
    }
    return this.crewConfigService.deleteById(id.trim());
  }
}
