import {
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
import { ClientConfigService } from './client-config.service';
import { CreateClientConfigDto } from './dto/create-config.dto';
import { UpdateClientConfigDto } from './dto/update-config.dto';

@Controller('client-config')
export class ClientConfigController {
  constructor(private readonly clientConfigService: ClientConfigService) {}

  @Get('get/version/:version')
  @HttpCode(HttpStatus.OK)
  findByBuildVersion(
    @Param('version') version: string,
    @Query('all') all: boolean,
  ) {
    return this.clientConfigService.findByVersion(version.trim(), all);
  }
}
