import { IsNotEmpty, IsString } from 'class-validator';

export class GuestLoginDto {
  @IsNotEmpty()
  @IsString()
  auth_id: string;
}

export class GoogleLoginDto {
  @IsNotEmpty()
  @IsString()
  auth_code: string;
}

export class FacebookLoginDto {
  @IsNotEmpty()
  @IsString()
  access_token: string;
}
