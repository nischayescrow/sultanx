import { Injectable } from '@nestjs/common';
import { CreateCarInventoryDto } from './dto/create-car-inventory.dto';
import { UpdateCarInventoryDto } from './dto/update-car-inventory.dto';

@Injectable()
export class CarInventoryService {
  create(createCarInventoryDto: CreateCarInventoryDto) {
    return 'This action adds a new carInventory';
  }

  findAll() {
    return `This action returns all carInventory`;
  }

  findOne(id: number) {
    return `This action returns a #${id} carInventory`;
  }

  update(id: number, updateCarInventoryDto: UpdateCarInventoryDto) {
    return `This action updates a #${id} carInventory`;
  }

  remove(id: number) {
    return `This action removes a #${id} carInventory`;
  }
}
