import { IsOptional, IsString } from 'class-validator';

export class InventoryFieldsQueryDto {
  /** Comma-separated garage response keys, e.g. `equipped_character,equipped_car`. */
  @IsOptional()
  @IsString()
  fields?: string;
}
