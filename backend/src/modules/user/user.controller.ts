import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Req,
  HttpCode,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { UserService } from './user.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

@Controller('admin/user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  async findById(@Param('id') id: string) {
    const findUser = await this.userService.findById(id.trim());

    if (!findUser || !findUser.data) {
      throw new NotFoundException('User do not found!');
    }

    return findUser;
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchUser(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    return this.userService.search(text, limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createUserDto: CreateUserDto) {
    return this.userService.create(createUserDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(@Param('id') id: string, @Body() updateUserDto: UpdateUserDto) {
    return this.userService.updateById(id.trim(), updateUserDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.userService.deleteById(id.trim());
  }
}
