import { Controller } from '@nestjs/common';
import { CarConfigService } from './car-config.service';

@Controller('car-config')
export class CarConfigController {
  constructor(private readonly carConfigService: CarConfigService) {}
}
