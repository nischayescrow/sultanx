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
}
