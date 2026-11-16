import { IsIn } from 'class-validator';

/** GCC plate countries (Number Plate Economy #5). */
export const PLATE_COUNTRY_CODES = ['UAE', 'KSA', 'KWT', 'QAT', 'BHR', 'OMN'];

/** PATCH /inventory/user/plate-country: the default plate's country (M15). */
export class DefaultPlateCountryDto {
  @IsIn(PLATE_COUNTRY_CODES)
  country: string;
}
