import { PartialType } from '@nestjs/mapped-types';
import { CreatePlayerInventoryDto } from './create-player-inventory.dto';
import { IsNotEmpty, IsString } from 'class-validator';

export class UpdatePlayerInventoryDto extends PartialType(
  CreatePlayerInventoryDto,
) {
  @IsNotEmpty()
  @IsString()
  user_id?: string;
}
