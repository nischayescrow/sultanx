import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import { QUEUE_MODES, type QueueMode } from '../types/matchmaking.types';

/** `POST /matchmaking/queue`. */
export class EnqueueDto {
  @IsIn(QUEUE_MODES)
  mode: QueueMode;

  /**
   * Garage-selected car (Room R34: no car select in the queue). Display only
   * on the rival-found / versus screens; scoring ignores the car.
   */
  @IsOptional()
  @IsString()
  @Length(1, 64)
  car?: string;
}
