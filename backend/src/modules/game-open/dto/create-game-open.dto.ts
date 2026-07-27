import { IsDate, IsMongoId, IsNotEmpty } from 'class-validator';
import { Type } from 'class-transformer';
import { PartialType } from '@nestjs/mapped-types';

export class CreateGameOpenLogDto {
  @IsNotEmpty()
  @IsMongoId()
  user_id: string;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  lastOpenedAt: Date;
}

export class UpdateGameOpenLogDto extends PartialType(CreateGameOpenLogDto) {}
