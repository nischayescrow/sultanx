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
} from '@nestjs/common';
import { CarConfigService } from './car-config.service';
import {
  CreateCarConfigDto,
  UpdateCarConfigDto,
} from './dto/create-car-config.dto';

@Controller('car-config')
export class CarConfigController {
  constructor(private readonly carConfigService: CarConfigService) {}
}
