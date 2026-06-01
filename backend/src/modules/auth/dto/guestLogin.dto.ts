import { IsNotEmpty, IsString } from 'class-validator';

export class GuestLoginDto {
  @IsNotEmpty()
  @IsString()
  auth_id: string;
}
