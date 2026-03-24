// import { PartialType } from '@nestjs/mapped-types';
// import {
//   IsArray,
//   IsDate,
//   IsEnum,
//   IsNotEmpty,
//   IsOptional,
//   IsString,
//   ValidateNested,
// } from 'class-validator';
// import { Type } from 'class-transformer';
// import { CreateParticipatedPlayerDto } from './create-match-history.dto';
// import { MatchStatus } from '../schemas/match-history.schema';

// export class UpdateParticipatedPlayerDto extends PartialType(
//   CreateParticipatedPlayerDto,
// ) {
//   @IsNotEmpty()
//   @IsString()
//   id: string;
// }

// export class UpdateMatchHistoryDto {
//   @IsOptional()
//   @IsNotEmpty()
//   @IsString()
//   room_id?: string;

//   @IsOptional()
//   @IsNotEmpty()
//   @IsString()
//   game_mode?: string;

//   @IsOptional()
//   @IsNotEmpty()
//   @IsString()
//   map_id?: string;

//   @IsOptional()
//   @IsArray()
//   @ValidateNested({ each: true })
//   @Type(() => UpdateParticipatedPlayerDto)
//   players?: UpdateParticipatedPlayerDto[];

//   @IsOptional()
//   @IsNotEmpty()
//   @IsEnum(MatchStatus)
//   status?: number;

//   @IsOptional()
//   @IsNotEmpty()
//   @Type(() => Date)
//   @IsDate()
//   started_at?: Date;

//   @IsOptional()
//   @IsNotEmpty()
//   @Type(() => Date)
//   @IsDate()
//   ended_at?: Date;
// }
