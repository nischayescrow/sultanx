import { PartialType } from '@nestjs/mapped-types';
import { CreateMatchPlayerDataDto } from './create-match-player-data.dto';

export class UpdateMatchPlayerDataDto extends PartialType(
  CreateMatchPlayerDataDto,
) {}
