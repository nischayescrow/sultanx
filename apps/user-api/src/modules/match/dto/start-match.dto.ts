import { IsInt, Max, Min } from 'class-validator';

/** Contract `StartRequest`: sent by the master client at countdown end. */
export class StartMatchDto {
  /** AI cars spawned to fill empty slots; auto rooms only, after `bot_fill_at`. */
  @IsInt()
  @Min(0)
  @Max(4)
  ai_fill: number;
}
