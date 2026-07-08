import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpStatus,
  HttpCode,
  Query,
} from '@nestjs/common';
import { CarService } from './car.service';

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
  findOneCar(@Param('id') id: string) {
    return this.carService.findById(id);
  }
}
