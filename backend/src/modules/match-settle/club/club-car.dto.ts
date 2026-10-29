import { IsBoolean, IsIn, IsOptional, Matches } from 'class-validator';
import type { ClubCarAction } from './club.types';

/** `POST /matches/:id/club/car` (Drift Club Exit / Enter car, Rules #30–38). */
export class ClubCarDto {
  @IsIn(['enter', 'exit', 'lock', 'unlock'])
  action: ClubCarAction;

  /** `home:<playerId>` (a Captain's own car, by 10-digit Player ID) or `grab:<slot>` (Car Grab spawn car). */
  @Matches(/^(home:\d{6,12}|grab:\d{1,6})$/)
  car: string;

  /** Enter by a passenger door: no key changes hands (the key is the driver seat's). */
  @IsOptional()
  @IsBoolean()
  passenger?: boolean;
}
