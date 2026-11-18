import { IsIn, IsString, MaxLength } from 'class-validator';

/** GCC plate countries (Number Plate Economy #5). */
export const PLATE_COUNTRY_CODES = ['UAE', 'KSA', 'KWT', 'QAT', 'BHR', 'OMN'];

/** PATCH /inventory/user/plate-country: the default plate's country (M15). */
export class DefaultPlateCountryDto {
  @IsIn(PLATE_COUNTRY_CODES)
  country: string;
}

/**
 * PATCH /inventory/user/plate-country/region: the device region (ISO code
 * such as "SA" / "SAU" or a locale tag such as "ar-SA"; "" when unknown).
 */
export class DeviceRegionDto {
  @IsString()
  @MaxLength(35)
  region: string;
}
