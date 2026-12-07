import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { IsDate, IsMongoId, IsNotEmpty } from 'class-validator';

export class CreateGameOpenDto {
  @IsNotEmpty()
  @IsMongoId()
  userId: string;

  @IsNotEmpty()
  @Type(() => Date)
  @IsDate()
  lastOpenedAt: Date;
}

export class UpdateGameOpenDto extends PartialType(CreateGameOpenDto) {}
