import { IsIn, Matches } from 'class-validator';
import { VIEW_KINDS } from './profile-views.rules';

/** BF24: the client opened another Captain's full Profile Card or Garage tab. */
export class RecordViewDto {
  @Matches(/^\d{10}$/, { message: 'player_id must be a 10-digit Player ID' })
  player_id: string;

  @IsIn([...VIEW_KINDS])
  kind: string;
}
