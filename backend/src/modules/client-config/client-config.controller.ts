import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { ClientConfigService } from './client-config.service';
import { RequirePermission } from '@/common/access/access.decorators';

// Read-only (MF1): MSV and maintenance are DriftGame's version_policy / maintenance keys (Maintenance & Version).
@RequirePermission('liveops')
@Controller('admin/client-config')
export class ClientConfigController {
  constructor(private readonly clientConfigService: ClientConfigService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid config id!');
    }

    return this.clientConfigService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchLevel(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.clientConfigService.findAll(limit, page);
    }

    return this.clientConfigService.search(text, limit, page);
  }

  @Get('get/version/:version')
  @HttpCode(HttpStatus.OK)
  findByBuildVersion(@Param('version') version: string) {
    if (version.trim().length <= 0) {
      throw new BadRequestException('Version is required!');
    }

    if (!/^\d+$/.test(version.trim())) {
      throw new BadRequestException('Version must be number!');
    }

    return this.clientConfigService.findByVersion(Number(version.trim()));
  }
}
