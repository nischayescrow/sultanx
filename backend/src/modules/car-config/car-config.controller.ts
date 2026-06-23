import {
  Controller,./car-config.service
  Get,
  Post,./dto/update-car-config.dto
  Body,
  Patch,
  Param,
  Delete,
} from '@nestjs/common';
import { CarInventoryService } from './car-inventory.service';
import { CreateCarInventoryDto } from './dto/create-car-config.dto';
import { UpdateCarInventoryDto } from './dto/update-car-inventory.dto';

@Controller('car-inventory')
export class CarInventoryController {
  constructor(private readonly carInventoryService: CarInventoryService) {}

  @Post()
  create(@Body() createCarInventoryDto: CreateCarInventoryDto) {
    return this.carInventoryService.create(createCarInventoryDto);
  }

  @Get()
  findAll() {
    return this.carInventoryService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.carInventoryService.findOne(+id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() updateCarInventoryDto: UpdateCarInventoryDto,
  ) {
    return this.carInventoryService.update(+id, updateCarInventoryDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.carInventoryService.remove(+id);
  }
}
