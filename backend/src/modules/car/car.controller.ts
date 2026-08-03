import {
  Controller,
  Get,
  Param,
  HttpStatus,
  HttpCode,
} from '@nestjs/common';
import { CarService } from './car.service';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('car')
export class CarController {
  constructor(private readonly carService: CarService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllCar() {
    return this.carService.findAll();
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findOneCar(@Param('id', ParseMongoIdPipe) id: string) {
    return this.carService.findById(id);
  }
}
