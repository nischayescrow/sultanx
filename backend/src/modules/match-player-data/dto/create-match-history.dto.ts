// import {
//   IsArray,
//   IsBoolean,
//   IsDate,
//   IsEnum,
//   IsNotEmpty,
//   IsNumber,
//   IsString,
//   Min,
//   ValidateNested,
// } from 'class-validator';
// import { Type } from 'class-transformer';
// import {
//   DoNotFinishReason,
//   MatchStatus,
// } from '../schemas/match-history.schema';

// export class CreateParticipatedPlayerDto {
//   @IsNotEmpty()
//   @IsString()
//   id: string;

//   @IsNotEmpty()
//   @IsBoolean()
//   is_master: boolean;

//   @IsNotEmpty()
//   @IsString()
//   car_id: string;

//   @IsNotEmpty()
//   @IsNumber()
//   @Min(1)
//   position: number;

//   @IsNotEmpty()
//   @IsBoolean()
//   finished: boolean;

//   @IsNotEmpty()
//   @IsNumber()
//   @Min(1)
//   finish_time_ms: number;

//   @IsNotEmpty()
//   @IsEnum(DoNotFinishReason)
//   dnf_reason: number;

//   @IsNotEmpty()
//   @IsNumber()
//   @Min(0)
//   xp: number;

//   @IsNotEmpty()
//   @IsNumber()
//   @Min(0)
//   coins: number;

//   @IsNotEmpty()
//   @IsNumber()
//   @Min(0)
//   drift_score: Number;

//   @IsNotEmpty()
//   @IsNumber()
//   @Min(0)
//   top_speed: Number;

//   @IsNotEmpty()
//   @IsNumber()
//   @Min(0)
//   nitro_usage: Number;

//   @IsNotEmpty()
//   @IsNumber()
//   @Min(0)
//   crashes: Number;
// }

// export class CreateMatchHistoryDto {
//   @IsNotEmpty()
//   @IsString()
//   room_id: string;

//   @IsNotEmpty()
//   @IsString()
//   game_mode: string;

//   @IsNotEmpty()
//   @IsString()
//   map_id: string;

//   @IsArray()
//   @ValidateNested({ each: true })
//   @Type(() => CreateParticipatedPlayerDto)
//   players: CreateParticipatedPlayerDto[];

//   @IsNotEmpty()
//   @IsEnum(MatchStatus)
//   status: number;

//   @IsNotEmpty()
//   @IsDate()
//   @Type(() => Date)
//   started_at: Date;

//   @IsNotEmpty()
//   @IsDate()
//   @Type(() => Date)
//   ended_at: Date;
// }
