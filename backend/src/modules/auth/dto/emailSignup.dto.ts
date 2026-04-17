import { CreateUserDto } from '@/modules/user/dto/create-user.dto';
import { PickType } from '@nestjs/mapped-types';
import { IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class EmailSignupDto extends PickType(CreateUserDto, [
  'first_name',
  'last_name',
  'password',
]) {
  @IsNotEmpty()
  @IsEmail()
  email: string;
}
