import { Controller, Get, HttpCode, HttpStatus, Param } from '@nestjs/common';
import { ClientConfigService } from './client-config.service';

@Controller('client-config')
export class ClientConfigController {
  constructor(private readonly clientConfigService: ClientConfigService) {}

  @Get('get/version/:version')
  @HttpCode(HttpStatus.OK)
  async findByVersion(@Param('version') version: number) {
    return await this.clientConfigService.findByVersion(version);
  }
}
