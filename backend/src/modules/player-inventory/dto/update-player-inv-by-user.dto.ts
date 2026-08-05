import { Type } from 'class-transformer';
import { IsNumber, IsOptional, Min, ValidateNested } from 'class-validator';
import {
  EquippedBadgesDto,
  EquippedPlayerEmotesDto,
} from './create-player-inventory.dto';

/**
 * PATCH /inventory/user/update — only global inventory equip slots.
 * Keys match garage findByUserId response `equipped_*` fields.
 * Car accessories equip via car-config, not this DTO.
 */
export class UpdatePlayerInvByUserDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_character?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_avatar?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_avatarFrame?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_nameFrame?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_title?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => EquippedBadgesDto)
  equipped_badges?: EquippedBadgesDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => EquippedPlayerEmotesDto)
  equipped_playerEmotes?: EquippedPlayerEmotesDto;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_victorySpray?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_companion?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  equipped_car?: number;
}
