import { IsNotEmpty, IsNumber, IsOptional, IsString } from 'class-validator';

export class CreatePlayerInventoryDto {
  @IsOptional()
  @IsString()
  equipped_avatar?: string;

  @IsOptional()
  @IsString()
  owned_avatars?: string[];

  @IsOptional()
  @IsString()
  equipped_car_id?: string;

  @IsOptional()
  @IsString()
  owned_car_ids?: string[];

  @IsOptional()
  @IsString()
  badges?: string[];

  @IsOptional()
  @IsString()
  achievements?: string[];

  @IsOptional()
  @IsNumber()
  totalCarOwned?: number;

  @IsOptional()
  @IsString()
  favourite_car_id?: string;
}
