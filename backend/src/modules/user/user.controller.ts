import {
  Controller,
  Get,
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
import type { FastifyRequest } from 'fastify';
import { UpdateUserByClientDto } from './dto/updateUserByClient.dto';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  async findById(
    @Param('id', ParseMongoIdPipe) id: string,
    @Query('all') all: boolean,
  ) {
    const findUser = await this.userService.findById(id, all);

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
    @Req() req: FastifyRequest,
  ) {
    return this.userService.search(req.user, text, limit, page);
  }

  // @Post('create')
  // @HttpCode(HttpStatus.CREATED)
  // create(@Body() createUserDto: CreateUserDto) {
  //   return this.userService.create(createUserDto);
  // }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateUserProfile(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updateUserDto: UpdateUserByClientDto,
  ) {
    return this.userService.updateUserProfile(id, updateUserDto);
  }

  @Delete('delete/me')
  @HttpCode(HttpStatus.OK)
  deleteById(@Req() req: FastifyRequest) {
    return this.userService.deleteById(req.user);
  }

  // @Delete('seed/delete/:id')
  // @HttpCode(HttpStatus.OK)
  // deleteOneById(@Param('id') id: string) {
  //   return this.userService.deleteUserAllData(id);
  // }
}
