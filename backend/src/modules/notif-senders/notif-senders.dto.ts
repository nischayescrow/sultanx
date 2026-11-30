import { IsIn, IsString, MaxLength } from 'class-validator';
import { REASK_MOMENTS } from './notif-senders.rules';
import { NT_PACE } from './notif-inapp.service';

/** BF25: an in-app card the client showed (NT-006 only). */
export class InappShownDto {
  @IsIn([NT_PACE])
  nt: string;
}

/** BF25: a value moment reached; the OS permission the device has now. */
export class ReaskDto {
  @IsIn([...REASK_MOMENTS])
  moment: string;

  @IsString()
  @MaxLength(16)
  permission: string;
}
