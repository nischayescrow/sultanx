import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Req,
} from '@nestjs/common';
import { ClientConfigService } from './client-config.service';
import type { Request } from 'express';

@Controller('client-config')
export class ClientConfigController {
  constructor(private readonly clientConfigService: ClientConfigService) {}

  @Get('get/version/:version')
  @HttpCode(HttpStatus.OK)
  async findByVersion(@Param('version') version: number, @Req() req: Request) {
    return await this.clientConfigService.findByVersion(version, req.user.id);
  }
}
