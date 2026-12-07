import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserRole } from '@/modules/user/schemas/user.schema';

/** ADM-47 add staff: username + password sign-in, one shared role. */
export class CreateStaffDto {
  /** Unique; used to sign in. */
  @Matches(/^[A-Za-z0-9._@-]{3,60}$/, {
    message: 'Username: 3–60 letters, digits, . _ @ or -',
  })
  username: string;

  @IsString()
  @MinLength(1)
  @MaxLength(60)
  firstName: string;

  @IsString()
  @MinLength(1)
  @MaxLength(60)
  lastName: string;

  /** Temporary password; the person sets their own at the first sign-in. */
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password: string;

  @IsEnum(UserRole)
  role: UserRole;
}

/** BF34b fix 25 (ADM-47): edit a staff member's name and sign-in username. */
export class UpdateStaffProfileDto {
  @IsOptional()
  @Matches(/^[A-Za-z0-9._@-]{3,60}$/, {
    message: 'Username: 3–60 letters, digits, . _ @ or -',
  })
  username?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  firstName?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  lastName?: string;
}

export class SetStaffRoleDto {
  @IsEnum(UserRole)
  role: UserRole;
}

export class SetStaffActiveDto {
  @IsBoolean()
  active: boolean;
}
