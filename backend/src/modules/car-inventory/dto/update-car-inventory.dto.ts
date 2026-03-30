import { PartialType } from '@nestjs/mapped-types';
import { CreateCarInventoryDto } from './create-car-inventory.dto';

export class UpdateCarInventoryDto extends PartialType(CreateCarInventoryDto) {}
